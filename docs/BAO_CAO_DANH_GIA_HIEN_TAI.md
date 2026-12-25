# Báo cáo đánh giá hiện trạng FinGuard

- Ngày đánh giá: 25/12/2026
- Nhánh làm việc: `ui-redesign`
- Commit baseline ban đầu: `47068f1d7f9aa1375eced4d2c027920978999e0c`
- Commit mới nhất đã lưu: `ddf3572` (`giaidoan6` — đã gồm trọn vẹn GĐ 0, 1, 2, 3, 4, 5, 6)
- Thay đổi chưa commit (working tree): **GĐ 7 — Regression, E2E và release** (`api/upload_invoice.php`, `tests/phase7_release_smoke_test.php`, `docs/RELEASE_CHECKLIST.md`, `docs/BAO_CAO_DANH_GIA_HIEN_TAI.md`, `PROJECT_STATE.md`)
- Phạm vi: toàn bộ cây dự án, giao diện, backend API, bảo mật, CSDL, ML/OCR, Docker và tài liệu hiện có
- Trạng thái: **báo cáo duy nhất hiện hành — đã hoàn tất toàn bộ 8/8 giai đoạn (GĐ 0 → GĐ 7)**

## 0. Tóm tắt tiến độ hiện tại (Đọc nhanh)

> **Mốc hiện tại:** Đã **hoàn thành trọn vẹn toàn bộ 8/8 giai đoạn (GĐ 0 → GĐ 7)** *(GĐ 0–6 đã commit ở `ddf3572`; GĐ 7 đang nằm trong working tree, chờ người dùng tự commit trên git)*. Hệ thống đã pass toàn bộ cổng kiểm thử tĩnh, unit, live MySQL (9/9 suites) và trình duyệt thật (Desktop/Tablet/Mobile + Production CSP + Accessibility) và sẵn sàng phát hành theo [docs/RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).

| Giai đoạn | Nội dung | Trạng thái | Ghi chú / File kiểm chứng |
|---|---|---|---|
| **GĐ 0** | Chốt baseline & test matrix | ✅ Hoàn thành | Đã commit (`316f357`); đã đối chiếu đủ live DB & E2E ở GĐ 7 |
| **GĐ 1** | Bảo mật nền & session | ✅ Hoàn thành (1A, 1B) | Đã commit (`316f357`): idle/absolute timeout live, CSRF login/register, Origin/Referer, proxy-safe IP/rate limit, cross-device revoke, CSP/HSTS (`tests/phase1_security_live_test.php` 8/8 PASS) |
| **GĐ 2** | Authorization & data isolation | ✅ Hoàn thành (2A, 2B) | Đã commit (`316f357`): `tests/authorization_live_test.php` PASS |
| **GĐ 3** | Data integrity & logic tài chính | ✅ Hoàn thành (3A–3D) | Đã commit (`316f357`): transfer lock, category delete guard, GET read-only, money limit & concurrency tests PASS |
| **GĐ 4** | UI/UX & frontend reliability | ✅ Hoàn thành | Đã commit (`316f357`): 6 ES modules, lazy/targeted refresh, anti double-submit, logout/network error UX |
| **GĐ 5** | ML/OCR & nghiệp vụ nâng cao | ✅ Hoàn thành | Đã commit (`10a2304`): OCR fixtures, ML class-imbalance metrics kiểm chứng DB thật, recurring execution API + CLI job, pagination & lọc khoảng ngày |
| **GĐ 6** | Backup, restore & vận hành | ✅ Hoàn thành | Đã commit (`ddf3572`): `scripts/backup_db.php`, `scripts/restore_db.php`, restore drill 100% trên DB tạm, retention, cron + Task Scheduler, chặn `seed.php` trên production, `docs/PRODUCTION_OPERATIONS.md` |
| **GĐ 7** | Regression, E2E & release | ✅ Hoàn thành | Fix magic-bytes MIME fallback trong `api/upload_invoice.php`, `tests/phase7_release_smoke_test.php` (16/16 PASS), full regression (PHP 38/38, JS 7/7, Node 10/10, Python 23/23, 9/9 live MySQL suites PASS), browser E2E desktop/tablet/mobile + CSP + accessibility PASS, `docs/RELEASE_CHECKLIST.md` — chưa commit |

*(Ghi chú: Đợt nâng cấp giao diện riêng trong `docs/UI_REDESIGN_LOG.md` đã hoàn tất 8/8 giai đoạn.)*

## 1. Kết luận tổng quan

FinGuard là ứng dụng tài chính cá nhân có phạm vi chức năng khá đầy đủ:

- PHP 8.3 + PDO MySQL/InnoDB
- Session + RBAC + CSRF
- Vanilla JavaScript + Bootstrap 5 + Chart.js
- Python stdlib cho ML và PyMuPDF/Pillow/Tesseract cho OCR
- Docker/Apache

Dự án đã đạt mức tốt cho đồ án và demo học thuật. Các nền tảng quan trọng như phân quyền backend, tách dữ liệu theo user, prepared statements, cookie bảo mật, CSRF authenticated request và kiểm tra input đã có.

Tuy nhiên, dự án chưa đạt mức production-ready. Các điểm cần ưu tiên là:

1. Hoàn thiện thu hồi phiên và kiểm thử session timeout bằng DB thật.
2. Backup/restore có kiểm thử.
3. Rate limit an toàn sau reverse proxy.
4. CSP/HSTS và chính sách public-auth.
5. Kiểm tra số dư khi chuyển tiền.
6. Ngăn xóa dữ liệu có cascade nguy hiểm.
7. Loại bỏ mutation khỏi GET.
8. Live DB/E2E/browser test.

## 2. Kết quả kiểm chứng đã chạy

| Kiểm tra | Kết quả |
|---|---|
| PHP syntax | 17/17 file `.php` pass, 0 lỗi |
| Python unit tests | 16/16 tests pass |
| DOM ID static check | 221 ID HTML, 147 ID được JavaScript gọi; không thiếu ID, không trùng ID |
| Git worktree | Không có thay đổi chưa commit |
| Live MySQL | Chưa chạy trong lượt đánh giá này |
| Browser E2E / visual | Chưa chạy trong lượt đánh giá này |

Các kết quả trên chỉ chứng minh syntax/test static. Không thay thế kiểm thử live với MySQL, session thật, upload thật và trình duyệt thật.

## 3. Cấu trúc hệ thống hiện tại

### 3.1. Giao diện

- `index.html`: toàn bộ DOM ứng dụng và modal.
- `assets/js/dashboard.js`: trạng thái ứng dụng, API call, render bảng/biểu đồ, event handling.
- `assets/css/style.css`: giao diện chính.
- `assets/css/responsive.css`: responsive và container queries.
- `assets/css/tokens.css`: design tokens.
- Font/vendor được đóng gói local.

### 3.2. Backend

- `api/bootstrap.php`: session, permission map, CSRF, validation, audit, logging, subprocess Python.
- `api/auth.php`: login/register/logout/profile/password.
- `api/transactions.php`: CRUD giao dịch, tags, đối soát.
- `api/resources.php`: ví, danh mục, tag, recurring, budget, saving goal.
- `api/admin.php`: dashboard admin, user, category, labels, ML, logs.
- `api/dashboard_stats.php`, `forecast.php`, `simulation.php`, `anomaly.php`: dashboard và ML.
- `api/import_csv.php`, `api/import_json.php`, `api/export.php`: nhập/xuất.
- `api/upload_invoice.php`, `api/invoice_file.php`: OCR và xem hóa đơn.

### 3.3. CSDL

Các nhóm bảng hiện có:

- Roles, Users
- Categories, Tags, Transaction Tags
- Wallets, Transactions
- Recurring Rules
- Invoices
- Budgets, Saving Goals
- ML Models, Training Labels
- Expense Forecasts, Anomaly Alerts
- Audit Logs, System Error Logs

### 3.4. ML/OCR

- `finance_ml.py`: Naive Bayes, OLS forecast, MAD anomaly, evaluation.
- `ocr_reconcile.py`: OCR hóa đơn, parse ngày/số tiền.
- `clean_csv.py`: chuẩn hóa CSV.

## 4. Những chức năng đã đạt được

### 4.1. Người dùng

- Đăng nhập, đăng ký, đăng xuất.
- Dashboard KPI và biểu đồ.
- CRUD giao dịch.
- Tìm kiếm/lọc loại và tag.
- Gắn tag vào giao dịch.
- Đối soát hóa đơn OCR.
- Xem file hóa đơn gốc qua endpoint có kiểm tra ownership.
- Ví và chuyển tiền nội bộ.
- Ngân sách tháng.
- Khoản chi định kỳ.
- Mục tiêu tiết kiệm.
- Danh mục cá nhân.
- Dự báo chi tiêu ba lớp.
- Mô phỏng giảm chi.
- Cảnh báo bất thường có phản hồi.
- Nhập CSV/JSON và xuất CSV/JSON.
- Cập nhật hồ sơ và đổi mật khẩu.

### 4.2. Quản trị

- Dashboard tổng hợp ẩn danh.
- Tạo, khóa/mở, đổi vai trò user.
- Chặn tự khóa/hạ quyền tài khoản đang đăng nhập.
- Chặn khóa/xóa admin hoạt động cuối cùng.
- CRUD danh mục chuẩn.
- CRUD nhãn huấn luyện chuẩn.
- Đánh giá ML.
- Xem audit logs và error logs.

### 4.3. Giao diện

- Responsive cho mobile/tablet/laptop/desktop.
- Container query cho grid.
- Mobile card cho bảng.
- Drawer mobile có focus trap và Escape.
- ARIA cho auth tab và điều hướng.
- Toast thông báo.
- Modal xác nhận thay cho `window.confirm`.
- Loading/disable nút cho nhiều form.
- Render dữ liệu động chủ yếu bằng `textContent`.
- Font/vendor offline.

## 5. Bảo mật hiện có

| Tính năng | Trạng thái | Đánh giá |
|---|---|---|
| Hash mật khẩu | Có | `password_hash(PASSWORD_DEFAULT)` |
| RBAC Admin/User | Có | Permission map ở backend |
| Dữ liệu riêng từng user | Có | API tài chính dùng session `user_id` |
| SQL Injection | Có | PDO prepared statements, native prepares |
| XSS frontend | Có phần | Dữ liệu động dùng DOM API, chưa có CSP |
| CSRF authenticated request | Có | `X-CSRF-Token` + `hash_equals` |
| CSRF login/register | Chưa | Chưa có token hoặc kiểm tra Origin/Referer |
| Rate limit login | Có phần | Email/IP, có rủi ro proxy |
| Rate limit register | Có | 10 tài khoản/60 phút theo IP |
| Cookie phiên | Có | HttpOnly, SameSite=Lax, Secure theo HTTPS |
| Regenerate session ID | Có | Khi login và đổi mật khẩu |
| Session timeout | Có phần | Idle/absolute timeout đã có; chưa live-test |
| Thu hồi phiên | Có phần | Logout destroy session; chưa có revoke cross-device |
| Nhật ký hoạt động | Có | Audit logs và system error logs |
| Kiểm tra quyền backend | Có | Không chỉ ẩn nút frontend |
| CSP/HSTS | Chưa | Chưa cấu hình |
| Backup/restore | Chưa | Chưa có script hoặc scheduler |

## 6. Lỗi và thiếu sót cần sửa

### 6.1. Bảo mật — mức cao

1. **Session timeout đã có nhưng chưa live-test**
   - Idle timeout và absolute timeout đã được thêm.
   - Chưa kiểm thử bằng session thật + MySQL.
   - Chưa có cơ chế revoke session cross-device từ server.

2. **Rate limit theo IP sau reverse proxy**
   - `TRUST_PROXY=0` mặc định.
   - Khi bật proxy, cần xác minh chain IP và xử lý trusted proxy.
   - IP chung có thể khóa login của nhiều user.

3. **Login/register chưa có CSRF**
   - SameSite=Lax giúp giảm rủi ro nhưng không thay cho CSRF token hoặc Origin/Referer check.

4. **Chưa có CSP/HSTS**
   - Thiếu lớp phòng thủ XSS và ép HTTPS ở HTTP header.

5. **Chưa có backup/restore**
   - Chỉ có khuyến nghị `mysqldump` trong tài liệu cũ.
   - Chưa có script, retention, restore drill hoặc scheduler.

6. **Demo credentials tồn tại trong source**
   - Seed/full SQL chứa tài khoản và mật khẩu demo.
   - Không được dùng seed/demo credentials trên production.

### 6.2. Logic backend — mức cao

1. **Chuyển tiền không kiểm tra số dư nguồn**
   - `api/transfer.php` chỉ kiểm tra ví tồn tại và khác nhau.
   - Không kiểm tra ví nguồn đủ tiền.
   - Có thể tạo số dư âm.

2. **Xóa danh mục cá nhân có thể cascade ngân sách**
   - `resources.php` xóa danh mục trực tiếp.
   - `budgets.category_id` có `ON DELETE CASCADE`.
   - Có thể xóa hàng loạt ngân sách của user.

3. **GET mutation đã được tách**
   - `dashboard_stats.php` GET chỉ đọc; POST `action=refresh` ghi anomaly alerts.
   - `forecast.php` GET chỉ đọc; POST `action=refresh` ghi cache forecast.
   - Frontend gọi POST refresh trước khi render dashboard/forecast.

4. **Logout lỗi bị bỏ qua**
   - Frontend dùng `catch {}`.
   - UI reset login dù server session có thể chưa được hủy.

5. **Không có luồng recurring thực tế**
   - Chỉ dùng recurring rules cho dự báo.
   - Không có cron hoặc nút ghi nhận giao dịch kỳ này.

### 6.3. Logic backend — mức trung bình

1. **Không có transaction lock cho số dư ví**
   - Chuyển tiền concurrent có thể tạo race.

2. **Không có pagination**
   - Transactions: 500 dòng.
   - Invoices: 100 dòng.
   - Admin logs: 50–200 dòng.

3. **Không có filter khoảng ngày tùy chọn**
   - Chỉ filter theo tháng.

4. **Không có giới hạn request chung**
   - Upload/OCR/import/retrain chưa có rate limit riêng.

5. **Subprocess Python**
   - Có timeout 45 giây ở OCR và 30 giây ở helper.
   - Cần kiểm tra tất cả endpoint gọi Python để bảo đảm timeout và cleanup nhất quán.

### 6.4. Giao diện / UX

1. **Reload quá rộng**
   - `refreshUserWorkspace()` tải đồng thời dashboard, forecast, transactions, planning và anomaly.
   - Một thao tác nhỏ có thể reload toàn bộ workspace.

2. **Một file JavaScript quá lớn**
   - `dashboard.js` tập trung state, API, render, event và modal.
   - Khó test và khó sửa từng vùng.

3. **Chưa có visual/browser E2E**
   - Responsive CSS có tốt nhưng chưa được xác nhận bằng trình duyệt thật.

4. **Chưa có test frontend**
   - Không có test DOM, event, modal, loading và request failure.

5. **Còn một số trạng thái lỗi**
   - Logout swallow error.
   - Một số endpoint chỉ hiển thị toast chung.
   - Chưa có test network failure và stale session.

### 6.5. ML/OCR

1. **Evaluation phân loại**
   - Đã deduplicate và stratify fold.
   - Cần kiểm tra lại với dữ liệu thật và phân bố class lệch.

2. **Forecast**
   - OLS đơn biến chưa nắm bắt mùa vụ/bất thường.
   - Cần kiểm chứng trên dữ liệu thật.

3. **Anomaly**
   - Precision chỉ tính trên phản hồi.
   - Chưa đo Recall hoặc false negative.

4. **OCR**
   - Parse số tiền đã được cải thiện.
   - Cần test thêm nhiều định dạng tiền Việt, PDF nhiều trang và ảnh chất lượng thấp.

## 7. Kế hoạch sửa theo nhiều giai đoạn

Không sửa đồng loạt. Mỗi giai đoạn phải pass test và được xác nhận trước khi chuyển sang giai đoạn kế tiếp.

### Giai đoạn 0 — Chốt baseline và test matrix

**Mục tiêu**

- Chốt hành vi hiện tại trước khi sửa.
- Không thay đổi code nghiệp vụ ở giai đoạn này.

**Việc cần làm**

- Lưu baseline PHP syntax, Python tests và DOM check.
- Tạo danh sách endpoint cần test.
- Tạo test matrix cho:
  - Login/register/logout
  - RBAC Admin/User
  - Ownership
  - CSRF
  - Upload/import/export
  - Transfer
  - Recurring/budget/category
  - Browser responsive

**Tiêu chí hoàn thành**

- Có checklist test có thể lặp lại.
- Có kết quả baseline rõ ràng.
- Không có thay đổi production behavior.

#### Kết quả baseline Giai đoạn 0

Ngày chốt: 25/12/2026

| Kiểm tra | Kết quả baseline |
|---|---|
| PHP syntax | PASS — 17/17 file `.php`, 0 lỗi |
| Python unit tests | PASS — 16/16 tests |
| DOM ID static check | PASS — 221 ID HTML, 147 ID JavaScript; không thiếu ID, không trùng ID |
| Git worktree | Có thay đổi tài liệu Giai đoạn 0; chưa sửa production code |
| Live MySQL integration | Chưa chạy |
| Browser E2E / visual | Chưa chạy |

#### Test matrix bắt buộc cho các giai đoạn sau

| Nhóm | Luồng cần test | Kết quả mong đợi |
|---|---|---|
| Auth | Register → Login → Session → Logout | Tạo tài khoản đúng; login trả user/permissions/CSRF; logout làm mất phiên |
| Auth lỗi | Email sai, mật khẩu sai, tài khoản inactive | Trả 400/401; không lộ trạng thái tài khoản; ghi login_failed |
| Session | Reload trang, hết idle, hết absolute, logout | Session hợp lệ được duy trì; session hết hạn bị chặn; logout không còn dùng được |
| CSRF | POST/PUT/PATCH/DELETE thiếu hoặc sai token | Trả 403; request hợp lệ pass |
| RBAC | User gọi admin API; Admin gọi user API | User bị 403; Admin chỉ được quyền phù hợp; không dùng frontend làm kiểm tra duy nhất |
| Ownership | User A đọc/sửa/xóa tài nguyên User B | Trả 403/404; không trả dữ liệu của User B |
| Transactions | Add/update/delete/filter/tag | Dữ liệu đúng user; amount/date/type hợp lệ; tag chỉ thuộc user |
| Transfer | Ví khác nhau, ví không tồn tại, số dư không đủ, concurrent transfer | Không tạo số dư âm; race không làm sai tổng |
| Category/budget | Xóa category đang dùng; đổi category; duplicate name | Không cascade mất ngân sách; trả lỗi rõ ràng |
| Invoice/OCR | JPG/PNG/WEBP/PDF hợp lệ, sai MIME, quá 12 MB, PDF nhiều trang | Chỉ nhận file hợp lệ; không lưu file rác; ownership được kiểm tra |
| Import/export | CSV/JSON hợp lệ, sai schema, duplicate, formula injection | Import đúng; duplicate bỏ qua; CSV export không thực thi công thức |
| ML | Classify, evaluate, forecast, anomaly | Không crash; metrics có giới hạn; không dùng dữ liệu cá nhân ngoài scope |
| Browser | Mobile/tablet/laptop/desktop, modal, drawer, toast, loading | Không overflow; focus trap; không double-submit; responsive pass |
| Regression | PHP syntax, Python tests, DOM check | Tất cả baseline pass sau mỗi giai đoạn |

#### Test case tối thiểu cho Giai đoạn 1

1. Login hợp lệ tạo session mới và CSRF token mới.
2. Session idle timeout làm request tiếp theo trả 401.
3. Absolute timeout không thể bị reset bằng activity.
4. Logout làm session hiện tại không còn dùng được.
5. Login/register thiếu CSRF token phải bị từ chối.
6. Login/register có CSRF token hợp lệ phải pass.
7. IP proxy không khóa sai nhóm user.
8. Request từ Origin không hợp lệ bị từ chối nếu policy yêu cầu.
9. Security headers có CSP/HSTS/`X-Content-Type-Options`/`X-Frame-Options`.
10. Cookie session có HttpOnly, Secure khi HTTPS và SameSite phù hợp.

#### Cổng xác nhận Giai đoạn 0

- [x] Baseline PHP syntax đã chụp.
- [x] Baseline Python tests đã chụp.
- [x] Baseline DOM static check đã chụp.
- [x] Test matrix có thể lặp lại đã ghi.
- [x] Không sửa production code.
- [ ] Live MySQL integration chưa có.
- [ ] Browser E2E / visual chưa có.

Giai đoạn 0 được xem là hoàn thành cho phần baseline static. Live MySQL và browser E2E vẫn là phần chưa thực hiện và phải được bổ sung trước Giai đoạn 7.

### Giai đoạn 1 — Bảo mật nền và session

**Mục tiêu**

- Hoàn thiện quản lý phiên và public-auth security.

**Việc cần làm**

- Idle timeout và absolute timeout.
- Session revoke/logout server-side.
- Xác minh session version hoặc phiên bản token.
- CSRF cho login/register.
- Origin/Referer check phù hợp với SameSite.
- Proxy-safe rate limit.
- CSP và HSTS cấu hình.

**Tiêu chí hoàn thành**

- Phiên hết hạn theo policy.
- Logout làm mất hiệu lực session trên server.
- Login/register chống CSRF.
- Không khóa sai user khi dùng proxy.
- Không có CSP violation ở luồng chính.

#### Giai đoạn 1A — Session timeout

**Trạng thái:** Đã sửa phần timeout, chưa sửa CSRF login/register, proxy-safe rate limit hoặc CSP/HSTS.

**Thay đổi**

- Thêm idle timeout mặc định 30 phút.
- Thêm absolute timeout mặc định 8 giờ.
- Ghi `auth_started_at` và `auth_last_activity_at` khi login.
- Cập nhật activity sau mỗi request authenticated hợp lệ.
- Absolute timeout không bị reset bởi activity.
- Session cũ thiếu timestamp được khởi tạo tại lần request tiếp theo.
- Timeout làm session bị clear, session file bị destroy và cookie bị xóa.
- Logout dùng cùng helper invalidate session.
- Thêm cấu hình `SESSION_IDLE_TIMEOUT_SECONDS` và `SESSION_ABSOLUTE_TIMEOUT_SECONDS`.

**Kiểm tra**

- `php tests/session_timeout_test.php`: PASS.
- PHP syntax: 19/19 file `.php` pass.
- Python regression: 16/16 tests pass.
- Live MySQL/session test: chưa chạy.

#### Giai đoạn 1B — Public-auth CSRF, Origin/Referer, Proxy-safe Rate Limit, Cross-device Revocation & CSP/HSTS

**Trạng thái:** PASS — Giai đoạn 1 đã hoàn thành trọn vẹn (đang nằm trong working tree, chờ người dùng tự thao tác git).

**Thay đổi**

- Thêm `api/security_policy.php`:
  - `resolve_client_ip()`: duyệt chuỗi `X-Forwarded-For` từ **phải sang trái** và chỉ tin cậy khi `TRUST_PROXY=1` và `REMOTE_ADDR` nằm trong danh sách proxy tin cậy (`TRUSTED_PROXIES`, mặc định loopback + private LAN CIDR), chặn giả mạo IP từ phía client.
  - `request_is_https()`: chỉ tin `X-Forwarded-Proto: https` từ proxy tin cậy.
  - `verify_origin_header()`: chặn `Origin`/`Referer` khác miền và `Origin: null` trên mọi request thay đổi trạng thái (`POST`/`PUT`/`PATCH`/`DELETE`), hỗ trợ `ALLOWED_ORIGINS` và `REQUIRE_ORIGIN_HEADER`.
  - `password_session_fingerprint()`: dấu vân tay `password_hash` gắn trong `$_SESSION['auth_pwd_fp']` để thu hồi ngay toàn bộ phiên ở các thiết bị khác khi mật khẩu thay đổi (không cần sửa schema DB).
  - `security_headers_for_api()`: phát đủ `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, và `Strict-Transport-Security` (khi HTTPS hoặc `FORCE_HSTS=1`).
- Cập nhật `api/bootstrap.php`, `api/auth.php`, `api/invoice_file.php`:
  - `GET api/auth.php?action=session` cấp public `csrf_token` ngay cả khi chưa đăng nhập.
  - `POST login` và `POST register` bắt buộc xác thực cả `Origin/Referer` lẫn `X-CSRF-Token`, xoay token sau register/login và regenerate session ID sau login/change_password.
  - `require_authenticated_user()` kiểm tra `auth_pwd_fp` và gọi `invalidate_session()` khi tài khoản bị khóa hoặc mật khẩu đổi ở thiết bị khác.
  - Rate limit đăng nhập tách riêng theo email (`LOGIN_RATE_LIMIT_EMAIL`, mặc định 10/15 phút) và theo IP thực sau proxy (`LOGIN_RATE_LIMIT_IP`, mặc định 50/15 phút) để không khóa oan các user khác dùng chung NAT/proxy.
- Cập nhật `.htaccess` và `.env.example`:
  - Bổ sung `Content-Security-Policy`, `Permissions-Policy` và `Strict-Transport-Security` (HTTPS) cho trang ứng dụng.
  - Ghi rõ các biến cấu hình mới trong `.env.example`.
- Cập nhật frontend `assets/js/dashboard.js`:
  - Lưu `csrf_token` từ `GET api/auth.php?action=session` lúc khởi động và tự làm mới qua `ensurePublicCsrfToken()` trước khi submit `loginForm`/`registerForm` (kể cả ngay sau khi đăng xuất mà không cần tải lại trang).
- Cập nhật 5 file test live GĐ 2–3 để lấy public CSRF trước khi login theo đúng chuẩn mới.

**Kiểm tra**

| Kiểm tra | Kết quả |
|---|---|
| `php tests/security_policy_test.php` | PASS |
| `php tests/session_timeout_test.php` | PASS |
| `php tests/phase1_security_live_test.php` (live PHP + MySQL, 8 kịch bản) | PASS — Security headers & HTTPS HSTS/Secure cookie, CSRF register/login + token rotation, Origin/Referer (`evil.example` / `Origin: null`), logout server-side invalidation (401), cross-device revocation sau đổi mật khẩu (401), live idle timeout (2s → 401), live absolute timeout (5s không bị reset bởi activity → 401), proxy-safe XFF & rate limit không khóa oan User B |
| 5 live PHP tests GĐ 2–3 (`authorization`, `transfer`, `category_delete`, `get_mutation`, `transaction_transfer`) | PASS — 5/5 |
| `node --test tests/frontend_reliability_test.mjs` | PASS — 9/9 (thêm test public CSRF bootstrap & refresh sau logout) |
| PHP syntax toàn project | PASS — 28/28 files |
| Python unit tests | PASS — 16/16 tests |
| Trình duyệt thật kiểm thử CSP + đăng nhập → đăng xuất → đăng nhập lại không reload (`http://127.0.0.1:8091/`) | PASS — 0 CSP violation, 0 lỗi console, 4 biểu đồ & modal hoạt động sạch |

**Cổng xác nhận Giai đoạn 1**

- [x] Idle timeout và absolute timeout đã kiểm thử live với DB thật.
- [x] Logout hủy phiên server-side (replay cookie cũ trả 401).
- [x] Thu hồi phiên chéo thiết bị khi đổi mật khẩu / khóa tài khoản.
- [x] CSRF cho login/register và mọi request authenticated.
- [x] Origin/Referer policy hoạt động cùng SameSite=Lax.
- [x] Proxy-safe IP parsing & rate limit không khóa sai user cùng NAT/proxy.
- [x] CSP và HSTS cấu hình đầy đủ, 0 CSP violation trên trình duyệt thật.
- [x] Giai đoạn 1 đã hoàn thành.

### Giai đoạn 2 — Authorization và data isolation

**Mục tiêu**

- Xác minh mọi endpoint không thể truy cập dữ liệu người khác.

**Việc cần làm**

- Review toàn bộ API theo `require_permission`.
- Test cross-user request.
- Test admin/user matrix.
- Kiểm tra GET/POST/DELETE.
- Kiểm tra upload invoice và export.
- Kiểm tra ownership cho category/tag/wallet/transaction.

#### Giai đoạn 2A — Review permission và ownership tĩnh

**Trạng thái:** Đã review tĩnh, chưa chạy live cross-user test.

**Kết quả review tĩnh**

| API | Permission / ownership | Kết quả |
|---|---|---|
| `auth.php` | Profile/password dùng session user; login/register public | PASS tĩnh |
| `transactions.php` | `finance.transactions`; mọi CRUD/filter/reconcile dùng session user | PASS tĩnh |
| `resources.php` | Permission theo resource; update/delete kiểm tra owned_id | PASS tĩnh |
| `transfer.php` | `finance.transfer`; ví nguồn/đích kiểm tra user_id | PASS tĩnh |
| `invoice_file.php` | `finance.invoices`; invoice query có `invoice_id + user_id` | PASS tĩnh |
| `upload_invoice.php` | `finance.invoices`; candidate transaction và insert dùng session user | PASS tĩnh |
| `import_csv.php` / `import_json.php` | `finance.import_export`; transaction insert dùng session user | PASS tĩnh |
| `export.php` | `finance.import_export`; export query `t.user_id = ?` | PASS tĩnh |
| `dashboard_stats.php` / `forecast.php` | Permission tài chính; query dùng session user | PASS tĩnh |
| `simulation.php` / `anomaly.php` | Permission tài chính; forecast/alert query dùng session user | PASS tĩnh |
| `admin.php` | Từng action gọi `require_permission('admin.*')` | PASS tĩnh |

**Phát hiện cần xác minh bằng live test**

- Không thấy endpoint tài chính nhận `user_id` từ request.
- Không thấy SQL update/delete tài chính thiếu điều kiện `user_id`.
- `admin.php` có `user_id` trong request theo đúng nghiệp vụ admin; không được coi là lỗ hổng.
- Cần live-test cross-user cho transaction, wallet, tag, invoice, anomaly, recurring/budget/goal.
- Cần live-test admin không thấy mô tả giao dịch cá nhân.

**Test cross-user tối thiểu**

1. User A gọi `GET transactions.php` và không nhận transaction của User B.
2. User A sửa/xóa transaction ID thuộc User B → 403/404.
3. User A dùng wallet/tag/category thuộc User B → 403/404.
4. User A xem invoice file của User B → 404.
5. User A sửa/xóa recurring/budget/goal của User B → 403/404.
6. User A feedback anomaly alert của User B → 403/404.
7. User A export dữ liệu và chỉ nhận dữ liệu của chính mình.
8. User A import CSV và dữ liệu được gắn đúng user A.
9. Admin dashboard không trả mô tả hoặc tên category cá nhân.
10. User thường gọi mọi action admin → 403.

**Cổng xác nhận Giai đoạn 2A**

- [x] Review permission và ownership tĩnh đã hoàn thành.
- [x] Không phát hiện lỗ hổng ownership rõ ràng ở review tĩnh.
- [x] Live cross-user test đã chạy.
- [x] Live admin/user matrix đã chạy.
- [ ] Chưa sửa production code ở Giai đoạn 2A.

**Tiêu chí hoàn thành**

- User A không thể đọc/sửa/xóa dữ liệu User B.
- Admin không thể xem mô tả giao dịch cá nhân.
- API trả 401/403 đúng.
- Không có endpoint nhận `user_id` từ request.

#### Giai đoạn 2B — Live cross-user / admin-user matrix

**Trạng thái:** PASS; không phát hiện lỗ hổng ownership trong phạm vi test.

**Môi trường test**

- Nhánh: `ui-redesign`
- PHP built-in server: `127.0.0.1:8091`
- MySQL PDO: kết nối thành công
- Database được seed bằng `php database/seed.php`
- Test script: `tests/authorization_live_test.php`

**Luồng đã test**

| Luồng | Kết quả |
|---|---|
| User A không nhận transaction của User B | PASS |
| User A sửa transaction User B | PASS — 404 |
| Export User A không chứa mô tả transaction User B | PASS |
| User A xem invoice User B | PASS — 404 |
| User A feedback anomaly User B | PASS — 404 |
| User A sửa wallet User B | PASS — 404 |
| User A sửa category User B | PASS — 403/404 |
| User A sửa tag User B | PASS — 404 |
| User A sửa recurring User B | PASS — 404 |
| User A sửa budget User B | PASS — 404 |
| User A sửa goal User B | PASS — 404 |
| Admin gọi admin summary | PASS — 200 |
| User thường gọi admin summary | PASS — 403 |
| Admin summary không chứa mô tả transaction test | PASS |

**Fixture và cleanup**

- Test tạo transaction, category, tag, recurring, budget và goal riêng cho User B.
- Mô tả transaction test là duy nhất để tránh false-positive với dữ liệu seed.
- Test tự cleanup tài nguyên đã tạo.
- Query cleanup sau test xác nhận:
  - transaction test: 0
  - category test: 0
  - tag test: 0
  - recurring test: 0
  - budget test: 0
  - goal test: 0

**Kiểm tra**

- `php tests/authorization_live_test.php`: PASS
- `php -l tests/authorization_live_test.php`: PASS
- PHP syntax toàn project: 20/20 pass
- Python regression: 16/16 pass
- `git diff --check`: PASS

**Cổng xác nhận Giai đoạn 2B**

- [x] Live cross-user test đã pass.
- [x] Live admin/user matrix đã pass.
- [x] Không phát hiện lỗ hổng ownership trong phạm vi test.
- [x] Test cleanup đã xác minh.
- [ ] Chưa test session timeout bằng DB thật — thuộc Giai đoạn 1.
- [ ] Chưa test CSRF login/register — thuộc Giai đoạn 1.
- [ ] Chưa sửa production code ở Giai đoạn 2B.

### Giai đoạn 3 — Data integrity và logic tài chính

**Mục tiêu**

- Sửa lỗi làm sai số dư hoặc mất dữ liệu.

**Việc cần làm**

- Kiểm tra số dư ví trước khi transfer.
- Dùng transaction + row lock cho transfer.
- Chặn xóa category đang dùng.
- Xử lý archive thay vì cascade xóa dữ liệu.
- Chuyển mutation khỏi GET sang POST hoặc job.
- Giới hạn số tiền nhất quán ở mọi API.
- Kiểm tra duplicate/fingerprint.

#### Giai đoạn 3A — Tính toàn vẹn chuyển tiền

**Trạng thái:** PASS; chưa sửa category/budget hoặc mutation GET.

**Thay đổi**

- `api/transfer.php` bắt đầu transaction trước khi đọc ví.
- Khóa hai ví bằng `SELECT ... FOR UPDATE` theo thứ tự `wallet_id`.
- Tính số dư nguồn từ:
  - opening balance
  - tổng Thu
  - trừ Chi và Transfer gửi
  - cộng Transfer nhận
- Nếu số dư nguồn không đủ, rollback và trả 400 kèm `available_balance`.
- Nếu ví không tồn tại hoặc không thuộc user, rollback và trả 403.
- Insert transaction chỉ chạy sau khi số dư được xác nhận.
- PDOException rollback rồi rethrow để exception handler xử lý.

**Test live**

| Luồng | Kết quả |
|---|---|
| Transfer 1001 từ ví có 1000 | PASS — 400, `available_balance = 1000` |
| Hai transfer 600 đồng thời từ ví có 1000 | PASS — 1 request 201, 1 request 400 |
| Số dư nguồn sau concurrent transfer | PASS — còn 400 |
| Cleanup test user | PASS — user/wallet/transaction test bị xóa |

**Kiểm tra**

- `php tests/transfer_live_test.php`: PASS
- `php -l api/transfer.php`: PASS
- `php -l tests/transfer_live_test.php`: PASS
- PHP syntax toàn project: 21/21 pass
- Python regression: 16/16 pass
- `git diff --check`: PASS

**Cổng xác nhận Giai đoạn 3A**

- [x] Không tạo transfer khi số dư nguồn không đủ.
- [x] Concurrent transfer không làm số dư âm.
- [x] Lock ví theo thứ tự để giảm deadlock.
- [x] Test cleanup xác minh.
- [ ] Chưa test transaction add/delete concurrent với transfer.
- [ ] Chưa sửa category/budget cascade.
- [ ] Chưa chuyển mutation khỏi GET.

#### Giai đoạn 3B — Ngăn xóa category làm mất budget

**Trạng thái:** PASS; chưa sửa mutation GET hoặc giới hạn số tiền.

**Thay đổi**

- `api/resources.php` xử lý DELETE category trong transaction riêng.
- Khóa category row bằng `SELECT ... FOR UPDATE`.
- Đếm budget thuộc user và category trước khi xóa.
- Nếu có budget, rollback và trả 409 với số lượng budget đang dùng.
- Nếu không có budget, xóa category trong cùng transaction và commit.
- PDOException rollback rồi rethrow.

**Test live**

| Luồng | Kết quả |
|---|---|
| Tạo category cá nhân + budget | PASS |
| Xóa category khi còn budget | PASS — 409 |
| Kiểm tra budget vẫn tồn tại | PASS |
| Xóa budget rồi xóa category | PASS — 200 |
| Cleanup test user/category/budget | PASS |

**Kiểm tra**

- `php tests/category_delete_live_test.php`: PASS
- `php -l api/resources.php`: PASS
- `php -l tests/category_delete_live_test.php`: PASS
- PHP syntax toàn project: 22/22 pass
- Python regression: 16/16 pass
- `git diff --check`: PASS

**Cổng xác nhận Giai đoạn 3B**

- [x] Không xóa category khi còn budget.
- [x] Budget không bị cascade khi category delete bị từ chối.
- [x] Xóa category sau khi budget đã được xóa.
- [x] Test cleanup xác minh.
- [ ] Chưa test concurrent budget insert/delete category.
- [ ] Chưa chuyển mutation khỏi GET.
- [ ] Chưa chuẩn hóa giới hạn số tiền.

#### Giai đoạn 3C — Loại bỏ mutation khỏi GET

**Trạng thái:** PASS; chưa chuẩn hóa giới hạn số tiền hoặc test concurrent add/delete.

**Thay đổi**

- `dashboard_stats.php` chỉ cho GET hoặc POST `action=refresh`.
- GET dashboard không upsert/xóa anomaly alerts.
- POST dashboard `action=refresh` mới ghi anomaly alerts và dọn pending stale.
- `forecast.php` chỉ cho GET hoặc POST `action=refresh`.
- GET forecast không ghi cache `expense_forecasts`.
- POST forecast `action=refresh` mới ghi cache khi dữ liệu thay đổi.
- Frontend `loadDashboard()` và `loadForecast()` gọi POST refresh rồi dùng response.

**Test live**

| Luồng | Kết quả |
|---|---|
| GET dashboard không đổi anomaly alert count | PASS |
| GET forecast không đổi forecast cache count | PASS |
| POST dashboard refresh ghi anomaly alert | PASS |
| POST forecast refresh ghi cache | PASS |
| Cleanup test user và dữ liệu | PASS |

**Kiểm tra**

- `php tests/get_mutation_live_test.php`: PASS
- `php -l api/dashboard_stats.php`: PASS
- `php -l api/forecast.php`: PASS
- `php -l tests/get_mutation_live_test.php`: PASS
- PHP syntax toàn project: 23/23 pass
- Python regression: 16/16 pass
- `git diff --check`: PASS

**Cổng xác nhận Giai đoạn 3C**

- [x] GET dashboard không ghi CSDL.
- [x] GET forecast không ghi CSDL.
- [x] POST refresh có CSRF và ghi cache/alert.
- [x] Frontend dùng POST refresh.
- [x] Test cleanup xác minh.
- [ ] Chưa test concurrent add/delete với transfer.
- [ ] Chưa chuẩn hóa giới hạn số tiền.

#### Giai đoạn 3D — Giới hạn số tiền và concurrent add/delete

**Trạng thái:** PASS; Giai đoạn 3 đã hoàn thành.

**Thay đổi**

- `api/upload_invoice.php` dùng `parse_money_amount(..., true)` để chặn số tiền OCR vượt `DECIMAL(15,0)`.
- `api/transactions.php` thêm lock wallet row cho transaction add.
- `api/transactions.php` delete lấy transaction row `FOR UPDATE`, khóa ví nguồn/đích, rồi mới release invoice/delete.
- Lock wallet theo thứ tự `wallet_id` để giảm deadlock.
- Transaction add/delete rollback khi PDOException.

**Test live**

| Luồng | Kết quả |
|---|---|
| Transfer 600 concurrent với add Thu 600 | PASS — cả hai 201, số dư cuối 1000 |
| Transfer 600 concurrent với delete Thu 600 | PASS — transfer 201, delete 200, số dư cuối 400 |
| `parse_money_amount` max `999999999999999` | PASS |
| `parse_money_amount` vượt max | PASS — trả null |
| `parse_money_amount` zero/negative/non-finite | PASS |
| Cleanup test user/wallet/transaction | PASS |

**Kiểm tra**

- `php tests/money_limit_test.php`: PASS
- `php tests/transaction_transfer_live_test.php`: PASS
- `php -l api/transactions.php`: PASS
- `php -l api/upload_invoice.php`: PASS
- `php -l tests/money_limit_test.php`: PASS
- `php -l tests/transaction_transfer_live_test.php`: PASS
- PHP syntax toàn project: 25/25 pass
- Python regression: 16/16 pass
- `git diff --check`: PASS

**Cổng xác nhận Giai đoạn 3D**

- [x] Số tiền vượt `DECIMAL(15,0)` không đi vào DB.
- [x] OCR amount vượt giới hạn trả lỗi rõ ràng.
- [x] Concurrent add Thu với transfer không làm sai số dư.
- [x] Concurrent delete Thu với transfer không làm sai số dư.
- [x] Test cleanup xác minh.
- [x] Giai đoạn 3 đã hoàn thành.

**Tiêu chí hoàn thành**

- Không tạo số dư âm.
- Concurrent transfer không làm sai số dư.
- Không xóa nhầm budget hoặc lịch sử.
- GET không thay đổi CSDL.
- Số tiền vượt giới hạn trả 400 rõ ràng.

### Giai đoạn 4 — UI/UX và frontend reliability

**Mục tiêu**

- Giảm tải không cần thiết và tăng độ tin cậy giao diện.

**Việc cần làm**

- Tách refresh theo phần bị thay đổi.
- Giảm API call sau thao tác nhỏ.
- Thêm test frontend cho event, modal và request.
- Chuẩn hóa error/loading.
- Xử lý logout failure rõ ràng.
- Tách `dashboard.js` thành modules nếu cần.
- Chạy visual test mobile/tablet/desktop.

**Tiêu chí hoàn thành**

- Một thao tác chỉ reload dữ liệu liên quan.
- Không double-submit.
- Network failure hiển thị trạng thái rõ ràng.
- Không có lỗi DOM khi đổi section/modal.
- Responsive pass trên browser thật.

#### Kết quả thực hiện Giai đoạn 4

**Trạng thái:** PASS — Giai đoạn 4 đã hoàn thành (đang nằm trong working tree, chờ người dùng tự thao tác git).

**Thay đổi chính**

- **Tách module ES cho frontend** (`index.html` dùng `<script type="module" src="assets/js/dashboard.js?v=20261225-p4"></script>`):
  - `assets/js/modules/state.js`: trạng thái ứng dụng, bảng ánh xạ loader theo section (`USER_SECTION_LOADERS`, `ADMIN_SECTION_LOADERS`, `MONTH_SCOPED_LOADERS`), cờ `loadedLoaders`/`staleLoaders`, và các hàm định dạng thuần.
  - `assets/js/modules/api.js`: `requestJson()` chuẩn hóa timeout (`AbortController`), phân loại lỗi mạng/offline/timeout/HTTP 5xx tiếng Việt, hook `401` hết phiên, bộ đếm chống race condition (`beginLoaderRequest`/`isLatestLoaderRequest`), và `runGuardedTask()` chống gửi trùng.
  - `assets/js/modules/ui.js`: toast, alert có cấu trúc, modal xác nhận `confirmAction`, sidebar drawer, `withFormSubmitGuard` + `withButtonLoading` chống double-submit, và `renderTableErrorState()` có nút **Thử lại** khi lỗi mạng (không để skeleton quay vô hạn).
  - `assets/js/modules/charts.js`: quản lý vòng đời 4 biểu đồ Chart.js và theme từ CSS tokens.
  - `assets/js/modules/user_workspace.js`: tách `loadPlanningResources()` thành 6 loader riêng (`loadWallets`, `loadCategories`, `loadBudgets`, `loadRecurring`, `loadGoals`, `loadTags`), nạp lười theo section (`ensureUserSectionFresh`) và refresh chọn lọc sau thao tác (`refreshAfterUserMutation`, `refreshAfterPlanningChange`, `handleMonthFilterChange`).
  - `assets/js/modules/admin_console.js`: nạp lười & refresh chọn lọc theo tab quản trị (`ensureAdminSectionFresh`, `refreshAfterAdminMutation`).
  - `assets/js/dashboard.js`: điểm khởi chạy gọn, an toàn DOM khi chuyển section/modal, hiển thị cảnh báo rõ nếu boot mất kết nối.
- **Giảm API call rõ rệt sau thao tác nhỏ**:
  - Đăng nhập vào `Tổng quan`: chỉ gọi 2 API (`dashboard` + `forecast`) thay vì 10 API.
  - Thêm/sửa/xóa mục tiêu tiết kiệm hoặc thêm thẻ (tag): chỉ gọi 1 API thay vì 6–7 API.
  - Thêm/sửa/xóa giao dịch: chỉ gọi 2 API (`transactions` + `wallets`) và đánh dấu `dashboard`/`forecast`/`anomalies` cần làm mới khi người dùng quay lại mục tương ứng.
  - Đổi bộ lọc tháng ở `Sổ giao dịch`: chỉ gọi 1 API (`transactions`) thay vì 10 API.
- **Xử lý lỗi logout rõ ràng (`handleLogout`)**:
  - Khóa nút trong lúc thoát (`Đang thoát...`), chống bấm đúp.
  - Nếu lỗi mạng hoặc máy chủ trả 5xx/4xx: giữ nguyên trạng thái phiên trên giao diện và hiển thị thông báo lỗi rõ ràng để người dùng thử lại, không tự reset giả như đã đăng xuất an toàn.
- **Bộ test frontend tự động**:
  - `tests/frontend_reliability_test.mjs` + `tests/esm_loader.mjs` (Node 20 `node:test`, không cần cài thêm npm package).

**Kiểm tra**

| Kiểm tra | Kết quả |
|---|---|
| `node --test tests/frontend_reliability_test.mjs` | PASS — 8/8 tests (DOM ID integrity 100%, CSRF/network/timeout/500/401, anti double-submit, logout failure/success, targeted refresh & lazy loading, partial network error retry UI, modal/tabs/section switch, boot network error) |
| JS syntax (`node --check` cho `dashboard.js` và 6 file `modules/*.js`) | PASS — 7/7 files |
| PHP syntax toàn project | PASS — 25/25 files |
| Python unit tests | PASS — 16/16 tests |
| Live browser E2E & visual trên `http://127.0.0.1:8092` | PASS — 0 console/page errors, 42/42 HTTP 200 (tất cả 6 module ES tải sạch), đăng nhập/đăng xuất, chuyển đủ 6 mục user, mở/đóng modal tài khoản, mở/đóng drawer tablet bằng nút & `Escape` |
| Responsive overflow check trên browser thật | PASS — Desktop `1440x900`, Tablet `768x1024`, Mobile `375x812` đều không tràn ngang |

**Cổng xác nhận Giai đoạn 4**

- [x] Một thao tác chỉ reload dữ liệu liên quan.
- [x] Không double-submit.
- [x] Network failure hiển thị trạng thái rõ ràng (có nút Thử lại trên bảng lỗi).
- [x] Logout failure không nuốt lỗi và không reset phiên giả.
- [x] Không có lỗi DOM khi đổi section/modal.
- [x] `dashboard.js` đã tách thành 6 module rõ ràng.
- [x] Responsive & E2E pass trên browser thật ở desktop/tablet/mobile.
- [x] Giai đoạn 4 đã hoàn thành.

### Giai đoạn 5 — ML/OCR và nghiệp vụ nâng cao

**Mục tiêu**

- Cải thiện độ tin cậy thuật toán và luồng recurring.

**Việc cần làm**

- Mở rộng test OCR với nhiều định dạng tiền/ngày.
- Test PDF nhiều trang và ảnh chất lượng thấp.
- Kiểm chứng ML trên dữ liệu thật.
- Tách model evaluation theo class imbalance.
- Thêm recurring execution/job.
- Xác định cách ghi nhận giao dịch định kỳ.
- Thêm pagination và filter theo ngày.

**Tiêu chí hoàn thành**

- OCR test có tập fixture rõ ràng.
- ML metrics không bị thổi phồng.
- Recurring có luồng ghi nhận có kiểm soát.
- Pagination không làm mất dữ liệu.

#### Kết quả thực hiện Giai đoạn 5

**Trạng thái:** PASS — Giai đoạn 5 đã hoàn thành (đang nằm trong working tree, chờ người dùng tự thao tác git).

**Thay đổi chính**

- **OCR pipeline & bộ fixture mở rộng (`python/ocr_reconcile.py`, `python/test_ocr_reconcile.py`)**:
  - Mở rộng `parse_amount()` hỗ trợ nhiều định dạng tiền Việt (`150k`, `150,5k`, `1.5tr`, `2,25 triệu`, `350 nghìn`, khoảng trắng ngăn nghìn `1 250 000 VNĐ`, hậu tố `,-` và `/-`, chặn ghép nhầm chuỗi tách rời như `15 20`).
  - Mở rộng `parse_invoice_date()` hỗ trợ thêm `05 Thg 12 2026`, `Th11`, `YYYY.MM.DD` và kiểm tra tính hợp lệ lịch.
  - Cải thiện `parse_invoice_lines()` phân biệt từ khóa tổng mạnh/phụ, loại trừ dòng nhiễu (`Tổng đài`, `Tiền khách đưa`, `Tiền thối`, `Chiết khấu`), hỗ trợ bố cục 2 dòng (nhãn trên, số tiền dưới).
  - Thêm `preprocess_image_for_ocr()` bằng Pillow (grayscale, upscale ảnh độ phân giải thấp bằng LANCZOS, lọc nhiễu MedianFilter, autocontrast, sharpen) kèm cờ cảnh báo `low_quality_warning`.
  - Hỗ trợ PDF nhiều trang: ưu tiên lớp text nhúng của hóa đơn điện tử trước khi fallback sang OCR ảnh, giới hạn số trang xử lý (`OCR_MAX_PDF_PAGES`, mặc định 5), trả `pages_processed` và `total_pages`, báo lỗi rõ cho PDF mã hóa / 0 trang.
- **Đánh giá ML tách rõ class imbalance & kiểm chứng trên DB thật (`python/finance_ml.py`, `python/test_finance_ml.py`, `assets/js/modules/state.js`, `assets/js/modules/admin_console.js`)**:
  - `evaluate_category_model()` bổ sung `balanced_accuracy`, `weighted_f1`, `minority_f1`, `majority_baseline_accuracy`, `imbalance_ratio`, `imbalance_level`, `underrepresented_classes` và bảng `per_class` (`support`, `precision`, `recall`, `f1`), cảnh báo trung thực khi dữ liệu lệch lớp thay vì chỉ hiển thị `accuracy`.
  - `evaluate_forecast_model()` bổ sung baseline `naive_mae` (tháng liền trước) và `beats_naive` để phát hiện ngay khi OLS chưa vượt baseline.
  - `evaluate_anomaly_model()` bổ sung `feedback_coverage` và cảnh báo cỡ mẫu nhỏ khi `evaluated_count < 5`.
  - **Kết quả kiểm chứng thực tế trên MySQL (`quanly_thuchi`)**:
    - *Category*: 94 mẫu duy nhất / 12 danh mục (từ 1.023 bản ghi thô); `imbalance_ratio = 26:1` (`severe`), `accuracy = 92.6%`, nhưng `balanced_accuracy = 63.9%`, `macro_f1 = 65.0%`, `minority_f1 = 40.0%` — lộ rõ các lớp ít mẫu (`Giáo dục`, `Y tế` chỉ 1 mẫu; `Freelance`, `Thưởng` 2 mẫu).
    - *Forecast*: 5 chuỗi / 40 điểm backtest; `MAE = 5.534.751 đ`, `MAPE = 22.8%`, `naive_mae = 5.134.650 đ` (`beats_naive = false`) — báo rõ giới hạn tuyến tính đơn biến.
    - *Anomaly*: 6 cảnh báo `pending`, 0 phản hồi (`status = insufficient_feedback`, `feedback_coverage = 0%`).
  - Giao diện Admin ML (`#adminRetrainCard`) hiển thị đầy đủ các chỉ số mới và bảng chi tiết `per_class`.
- **Luồng ghi nhận khoản chi định kỳ có kiểm soát (`api/recurring_service.php`, `api/resources.php`, `scripts/run_recurring.php`, `index.html`, `assets/js/modules/user_workspace.js`, `assets/js/dashboard.js`)**:
  - `advance_recurring_date()` tính kỳ kế tiếp an toàn cuối tháng (`31/01 -> 28/02` hoặc `29/02` năm nhuận, `29/02 -> 28/02` năm thường).
  - `execute_recurring_rules()` chạy trong DB transaction (`FOR UPDATE` khóa rule và ví), chống trùng tuyệt đối bằng `external_fingerprint = sha256("recurring:{userId}:{ruleId}:{date}")` (tận dụng `uq_transactions_fingerprint`), tự tắt `is_active = FALSE` khi vượt `end_date`.
  - API `POST api/resources.php?resource=recurring` (`action=execute`) hỗ trợ ghi nhận 1 kỳ của 1 khoản hoặc ghi nhận hàng loạt các khoản đến hạn; `GET` trả thêm `is_due` và `due_count`.
  - CLI job `scripts/run_recurring.php` (`--dry-run`, `--date=YYYY-MM-DD`, `--user-id=N`) sẵn sàng cho cron/Task Scheduler; chặn truy cập HTTP vào `scripts/` và `tests/` trong `.htaccess`.
  - UI thêm nút **Ghi nhận đến hạn (N)** và nút **Ghi nhận** theo từng dòng kèm modal xác nhận.
- **Phân trang & lọc theo khoảng ngày tùy chọn (`api/transactions.php`, `api/export.php`, `api/admin.php`, `index.html`, `assets/css/style.css`, `assets/js/modules/{state,ui,user_workspace,admin_console}.js`, `assets/js/dashboard.js`)**:
  - `api/transactions.php`: hỗ trợ `date_from`/`date_to` (validate định dạng và `date_from <= date_to`, ưu tiên hơn `month`), phân trang độc lập cho `transactions` (`page`, `per_page`, `pagination`) và `invoices` (`invoice_page`, `invoice_per_page`, `invoice_pagination`), tự clamp trang cuối.
  - `api/export.php`: đồng bộ lọc `date_from`/`date_to` khi xuất CSV/JSON.
  - `api/admin.php?action=logs`: hỗ trợ `date_from`/`date_to` và phân trang độc lập `audit_page`/`error_page` (`audit_pagination`, `error_pagination`).
  - UI bổ sung ô lọc khoảng ngày và thanh phân trang dùng chung `renderPagination()` cho 4 bảng (Sổ giao dịch, Hóa đơn, Nhật ký lỗi, Nhật ký kiểm toán).

**Kiểm tra**

| Kiểm tra | Kết quả |
|---|---|
| `python -m unittest discover -s python -p "test_*.py"` | PASS — 23/23 tests (OCR fixtures/ảnh mờ/PDF nhiều trang + ML class imbalance & baselines + CSV) |
| `php tests/recurring_service_test.php` | PASS — 12/12 assertions |
| `php tests/phase5_live_test.php` (live PHP + MySQL) | PASS — Recurring API/CLI idempotency, pagination 13/13 không trùng/không sót + clamp page, lọc khoảng ngày + export, admin logs pagination, đánh giá 3 model ML trên DB thật |
| `node --test tests/frontend_reliability_test.mjs` | PASS — 10/10 tests (DOM ID 100%, pagination, date-range/export sync, recurring button) |
| Regression live GĐ 1–3 (`phase1_security`, `authorization`, `transfer`, `category_delete`, `get_mutation`, `transaction_transfer`) | PASS — 6/6 suites |
| PHP syntax toàn project (`api/`, `config/`, `database/`, `scripts/`, `tests/`) | PASS — 32/32 files |
| JS syntax (`node --check` cho `dashboard.js` và 6 `modules/*.js`) | PASS — 7/7 files |
| Trình duyệt thật (`http://127.0.0.1:8097/`, desktop `1440x900`) | PASS — 0 lỗi console, 0 request >= 400, 0 tràn ngang; xác minh lọc khoảng ngày 258 GD/11 trang → chuyển trang 2 → đặt lại, nút `Ghi nhận đến hạn (4)`, Admin ML hiển thị đủ metrics imbalance + bảng 12 lớp `per_class`, Admin logs phân trang 183 bản ghi |

**Cổng xác nhận Giai đoạn 5**

- [x] OCR test có tập fixture rõ ràng (tiền Việt, ngày, ảnh chất lượng thấp, PDF nhiều trang).
- [x] ML metrics không bị thổi phồng, tách rõ class imbalance & baseline, đã kiểm chứng trên DB thật.
- [x] Recurring có luồng ghi nhận có kiểm soát (API + CLI job + UI) và chống trùng tuyệt đối.
- [x] Pagination không làm mất dữ liệu / không trùng, có lọc khoảng ngày đồng bộ với export & admin logs.
- [x] Giai đoạn 5 đã hoàn thành.

### Giai đoạn 6 — Backup, restore và vận hành

**Mục tiêu**

- Có khả năng phục hồi dữ liệu và deploy an toàn.

**Việc cần làm**

- Script backup MySQL.
- Script restore.
- Retention policy.
- Scheduler/cron.
- Backup verification.
- Restore drill trên DB tạm.
- Production config checklist.
- Không dùng demo credentials.

**Tiêu chí hoàn thành**

- Backup chạy tự động.
- Restore được test trên DB tạm.
- Có log backup/restore.
- Có rollback plan.
- Production không chứa seed/demo credentials.

#### Kết quả thực hiện Giai đoạn 6

**Trạng thái:** PASS — Giai đoạn 6 đã hoàn thành (đang nằm trong working tree, chờ người dùng tự thao tác git).

**Thay đổi chính**

- **Bộ script Backup, Verify, Retention & Restore (`scripts/backup_lib.php`, `scripts/backup_db.php`, `scripts/restore_db.php`)**:
  - Tự động dò `mysqldump`/`mysql` (hỗ trợ env `MYSQLDUMP_BIN`/`MYSQL_BIN`, `PATH`, và đường dẫn cài đặt MySQL 8.0/MariaDB/XAMPP trên Windows), truyền mật khẩu qua `MYSQL_PWD` (không lộ trên command line), có fallback xuất dump thuần PDO (xử lý an toàn cột `GENERATED` như `categories.scope_user_id`).
  - Nén gzip (`.sql.gz`), tạo checksum SHA-256 (`.sha256`) và metadata JSON (`.meta.json` chứa số bảng & số dòng từng bảng), tự động verify ngay sau khi dump.
  - Chính sách retention mặc định giữ 14 ngày và tối thiểu 5 bản gần nhất (`BACKUP_RETENTION_DAYS`, `BACKUP_RETENTION_MIN_KEEP`), dọn đồng bộ cả `.sql.gz`, `.sha256` và `.meta.json`.
  - Script restore bắt buộc cờ an toàn `--confirm`, kiểm tra SHA-256 trước khi nạp, hỗ trợ `--target-db`, `--create-db`, `--verify-counts` để chạy restore drill không ảnh hưởng DB chính.
  - Ghi log cấu trúc JSON-lines vào `backups/backup.log` và `backups/restore.log`; khóa thư mục `backups/` trong `.gitignore` và `.htaccess`.
- **Scheduler / Cron (`scripts/schedules/crontab.example`, `scripts/schedules/register_windows_tasks.ps1`)**:
  - Cung cấp mẫu cron Linux và script đăng ký Windows Task Scheduler (hỗ trợ `-DryRun`) cho cả backup hằng ngày (`02:00`), verify hằng tuần và `scripts/run_recurring.php` (`00:15`).
- **Chặn demo credentials trên Production (`database/seed.php`, `scripts/init_production.php`, `.env.example`)**:
  - `database/seed.php` chặn truy cập HTTP và chặn cứng khi `APP_ENV=production`/`prod`.
  - Tạo mới `scripts/init_production.php` khởi tạo production sạch (2 `roles`, 13 `categories` chuẩn, tùy chọn tạo 1 admin với mật khẩu >= 12 ký tự, cấm `@demo.vn` / `Demo123!`), kèm chế độ `--check-only` phát hiện tài khoản demo còn sót.
- **Tài liệu vận hành & kế hoạch Rollback (`docs/PRODUCTION_OPERATIONS.md`)**:
  - Checklist cấu hình production đầy đủ, quy trình backup/verify/retention, hướng dẫn restore drill, và kế hoạch rollback code + DB chi tiết.

**Kiểm tra**

| Kiểm tra | Kết quả |
|---|---|
| `php tests/phase6_backup_restore_test.php` (live MySQL) | PASS — 19/19 assertions: backup `mysqldump` + tự verify, phát hiện sửa đổi SHA-256, chặn restore thiếu `--confirm`, restore drill trên DB tạm khớp tuyệt đối **1.677 dòng / 17 bảng**, backup fallback `PDO` + restore drill DB tạm #2, retention giữ đúng `min_keep` và dọn sidecars, chặn `database/seed.php` khi `APP_ENV=production`, khởi tạo DB production sạch 0 tài khoản `@demo.vn` |
| `scripts/schedules/register_windows_tasks.ps1 -DryRun` | PASS — tạo đúng định nghĩa 2 task `FinGuard_Daily_MySQL_Backup` và `FinGuard_Daily_Recurring_Job` |
| PHP syntax toàn project | PASS — 37/37 files |
| `git diff --check` | PASS |

**Cổng xác nhận Giai đoạn 6**

- [x] Backup chạy tự động qua cron / Task Scheduler, có nén + SHA-256 + retention.
- [x] Restore được test thực chiến trên DB tạm (khớp 100% số bảng & số dòng).
- [x] Có log backup và restore (`backups/backup.log`, `backups/restore.log`).
- [x] Có checklist production và kế hoạch rollback rõ ràng (`docs/PRODUCTION_OPERATIONS.md`).
- [x] Production không chứa seed/demo credentials (`database/seed.php` bị chặn khi `APP_ENV=production`, có `scripts/init_production.php`).
- [x] Giai đoạn 6 đã hoàn thành.

### Giai đoạn 7 — Regression, E2E và release

**Mục tiêu**

- Xác nhận toàn bộ hệ thống trước release.

**Việc cần làm**

- Chạy PHP syntax.
- Chạy Python tests.
- Chạy live MySQL integration.
- Chạy browser E2E.
- Test cross-user, CSRF, session timeout.
- Test upload/import/export.
- Test responsive và accessibility cơ bản.
- Chạy security smoke test.
- Cập nhật tài liệu release.

**Tiêu chí hoàn thành**

- Không có regression ở luồng chính.
- Không có lỗi PHP/Python.
- Không có lỗ hổng ownership/CSRF/session rõ ràng.
- Live DB và browser test pass.
- Có release checklist.

#### Kết quả thực hiện Giai đoạn 7

**Trạng thái:** PASS — Toàn bộ 8/8 giai đoạn (GĐ 0 → GĐ 7) đã hoàn thành (thay đổi GĐ 7 đang nằm trong working tree, chờ người dùng tự thao tác git).

**Phát hiện & sửa lỗi trong quá trình smoke test**

- `api/upload_invoice.php`: khi chạy trên PHP 8.3 mặc định không bật `ext-fileinfo` (Windows), `new finfo(FILEINFO_MIME_TYPE)` gây HTTP 500 thay vì trả 400 cho file giả mạo MIME. Đã bổ sung `detect_invoice_mime()` ưu tiên `finfo` và tự fallback sang kiểm tra **magic bytes** thực tế của JPG/PNG/WEBP/PDF, chặn 100% file giả mạo MIME và không để lại file rác.

**Kết quả chạy toàn bộ bộ kiểm thử cuối cùng**

| Hạng mục | Kết quả |
|---|---|
| `php -l` toàn bộ dự án (`api/`, `config/`, `database/`, `scripts/`, `tests/`) | **PASS — 38/38 files** |
| `node --check` (`dashboard.js` + 6 ES modules) | **PASS — 7/7 files** |
| `node --test tests/frontend_reliability_test.mjs` | **PASS — 10/10 tests** (DOM ID 100% khớp `index.html`) |
| `python -m unittest discover -s python -p "test_*.py"` | **PASS — 23/23 tests** |
| PHP unit tests (`security_policy`, `session_timeout`, `money_limit`, `recurring_service`) | **PASS — 4/4 suites** |
| Live MySQL integration (`phase1_security`, `authorization`, `transfer`, `category_delete`, `get_mutation`, `transaction_transfer`, `phase5`, `phase6_backup_restore`, `phase7_release_smoke`) | **PASS — 9/9 suites** |
| Browser E2E + Production CSP + Responsive + Accessibility (`http://127.0.0.1:8099/`) | **PASS** — 0 CSP violation, 0 lỗi console, 0 request >= 400, 0 tràn ngang trên `1440x900` / `768x1024` / `375x812`, 4 biểu đồ render đầy đủ, Auth ARIA tablist + form labels + Tablet drawer `Escape` pass |
| Tài liệu release | Đã tạo [docs/RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) |

**Cổng xác nhận Giai đoạn 7**

- [x] Không có regression ở bất kỳ luồng chính nào.
- [x] Không có lỗi PHP/Python/JS.
- [x] Không có lỗ hổng ownership/CSRF/session/upload rõ ràng.
- [x] Toàn bộ Live DB (9/9) và Browser E2E (desktop/tablet/mobile + CSP + accessibility) đều PASS.
- [x] Có tài liệu release checklist (`docs/RELEASE_CHECKLIST.md`) và vận hành/rollback (`docs/PRODUCTION_OPERATIONS.md`).
- [x] Giai đoạn 7 đã hoàn thành — dự án sẵn sàng cho bước phát hành.

## 8. Thứ tự thực hiện đề xuất

1. Giai đoạn 0 — baseline/test matrix
2. Giai đoạn 1 — session/public-auth security
3. Giai đoạn 2 — authorization/data isolation
4. Giai đoạn 3 — data integrity
5. Giai đoạn 4 — UI reliability
6. Giai đoạn 5 — ML/OCR/recurring
7. Giai đoạn 6 — backup/restore
8. Giai đoạn 7 — regression/E2E/release

Không nên sửa giai đoạn sau khi giai đoạn trước chưa pass. Mỗi giai đoạn cần có:

- Danh sách file thay đổi.
- Test case mới.
- Kết quả test.
- Rủi ro còn lại.
- Xác nhận trước khi tiếp tục.

## 9. Quyết định hiện tại

- Các báo cáo đánh giá cũ đã được loại bỏ.
- Chỉ còn một báo cáo đánh giá hiện hành.
- `docs/UI_REDESIGN_LOG.md` được giữ lại vì đây là log thiết kế, không phải báo cáo đánh giá.
- Chưa sửa code trong lượt này.
- Chờ lệnh tiếp theo để bắt đầu từng giai đoạn theo thứ tự đã chốt.
