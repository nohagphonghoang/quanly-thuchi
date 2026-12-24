# Báo cáo Đánh giá Tổng thể Dự án FinGuard (`quanly_thuchi`)

- **Ngày đánh giá:** 2026-12-24
- **Phiên bản mã nguồn (Git HEAD):** `6c6a6cb` (`phase2`, sau hoàn thiện GĐ 1–8 thiết kế giao diện)
- **Kiến trúc kỹ thuật:** PHP 8.3 (PDO MySQL/InnoDB 3NF, Session + CSRF + RBAC) · Python 3 (stdlib ML + PyMuPDF/Pillow/Tesseract OCR) · Vanilla JS + Bootstrap 5.3.3 + Chart.js 4.4.4 (100% offline vendor & local fonts) · Docker/Apache
- **Kết quả kiểm tra tĩnh & Unit Test tại thời điểm đánh giá:**
  - `php -l` trên toàn bộ **16/16** file `.php`: **PASS (0 lỗi cú pháp)**
  - `python -m unittest discover -s python`: **PASS (10/10 test cases trong 0.063s)**

---

## 1. Chấm điểm Tổng quan

| Hạng mục | Điểm (thang 10) | Nhận xét ngắn gọn |
| :--- | :---: | :--- |
| **Chức năng (Functionality)** | **8.0 / 10** | Bao phủ đầy đủ nghiệp vụ tài chính cá nhân, OCR, ML, dự báo & quản trị RBAC; còn thiếu UI chỉnh sửa cho các mục Kế hoạch và chưa gắn kết `Tags` vào giao dịch. |
| **Logic & Bảo mật (Logic / Backend / ML)** | **7.8 / 10** | Bảo mật nền tốt (PDO prepared, CSRF, HttpOnly session, RBAC ẩn danh, CSV formula guard); vẫn còn một số lỗi logic tế nhị ở đối soát hóa đơn, công thức dự báo biến đổi, OCR parse số tiền và rate-limit sau proxy. |
| **Giao diện & Trải nghiệm (UI / UX)** | **8.7 / 10** | Nổi bật so với mặt bằng đồ án: Design System chuẩn, 100% offline font/vendor, Container Queries + 6 breakpoints, bảng mobile-card, A11y tốt, chống XSS bằng DOM API; cần tối ưu reload toàn trang và chống double-submit trên form phụ. |
| **Tổng thể dự án** | **8.2 / 10** | **Tốt — sẵn sàng trình diễn / bảo vệ đồ án**, cần xử lý các điểm P1/P2 bên dưới để đạt mức production-ready. |

---

## 2. Đánh giá Chi tiết theo Chức năng

### 2.1. Điểm mạnh
1. **Phạm vi nghiệp vụ đầy đủ & thực tế:**
   - **Người dùng (`user`):** Dashboard KPI + 4 biểu đồ (Xu hướng 6 tháng, Cơ cấu chi, Tiến độ ngân sách, Dòng tiền theo ngày), Sổ giao dịch (CRUD + tìm kiếm/lọc), Đối soát hóa đơn OCR (JPG/PNG/WEBP/PDF), Đa ví & Chuyển tiền nội bộ (`Transfer` tách khỏi Thu/Chi), Ngân sách tháng, Khoản chi định kỳ, Mục tiêu tiết kiệm, Danh mục cá nhân, Thẻ (Tags), Dự báo chi tiêu 3 lớp, Mô phỏng giảm chi (What-if), Cảnh báo bất thường có phản hồi Đúng/Sai, Nhập/Xuất CSV & JSON, In báo cáo, Quản lý hồ sơ & Đổi mật khẩu.
   - **Quản trị (`admin`):** Tổng quan ẩn danh theo danh mục chuẩn, CRUD tài khoản + khóa/mở + đổi vai trò (có chặn tự khóa/xóa admin cuối cùng), CRUD danh mục chuẩn, CRUD nhãn huấn luyện chuẩn, Đánh giá/Huấn luyện lại 3 mô hình ML bằng dữ liệu thật, Nhật ký lỗi & Audit logs có lọc mức độ.
2. **Tách biệt quyền rõ ràng (Least Privilege):** Ma trận `ROLE_PERMISSIONS` trong `api/bootstrap.php` tách hẳn quyền `admin.*` và `finance.*`; Admin không xem được mô tả giao dịch cá nhân hay tên danh mục riêng của User.
3. **Đóng gói triển khai tốt:** Có sẵn `Dockerfile`, `docker-entrypoint.sh`, `database/schema.sql`, `database/quanly_thuchi_full.sql`, `database/seed.php`, `.htaccess` chặn truy cập trực tiếp vào `config/`, `database/`, `python/`, `uploads/`, `docs/`.

### 2.2. Khoảng trống & Chức năng chưa trọn vẹn
| Mức độ | Vấn đề | Chi tiết kỹ thuật |
| :---: | :--- | :--- |
| **Cao (P1)** | **Chức năng Thẻ (`tags`) bị cô lập khỏi Giao dịch** | Bảng `transaction_tags` có trong `database/schema.sql` và được seed trong `database/seed.php`, nhưng `api/transactions.php` và `index.html`/`dashboard.js` **chưa hỗ trợ gắn tag khi thêm/sửa giao dịch, hiển thị tag trên dòng giao dịch hay lọc theo tag**. Hiện người dùng chỉ tạo/xóa tên tag cho có. |
| **Cao (P1)** | **6 mục Kế hoạch & Ví thiếu giao diện Chỉnh sửa (Update UI)** | `api/resources.php` đã hỗ trợ cập nhật (`POST` kèm `id`) cho `wallets`, `categories`, `tags`, `recurring`, `budgets`, `goals`. Tuy nhiên `assets/js/dashboard.js` chỉ hiển thị nút **Xóa**, không có nút **Sửa**. Đặc biệt ở **Mục tiêu tiết kiệm (`saving_goals`)**, người dùng không thể cập nhật `saved_amount`, `target_date` hay chuyển trạng thái `active` → `completed`/`paused` ngoài cách xóa tạo lại. |
| **Trung bình (P2)** | **Khoản định kỳ (`recurring_rules`) chưa có luồng ghi nhận giao dịch & thiếu `end_date` trên UI** | Form `#recurringForm` không có ô `end_date` và nút bật/tắt `is_active`; hệ thống mới dùng `recurring_rules` cho dự báo chứ chưa có nút "Ghi nhận giao dịch kỳ này" hoặc cron tự tạo giao dịch đến hạn. |
| **Trung bình (P2)** | **Hóa đơn đã tải không xem lại được ảnh/PDF gốc** | File hóa đơn được lưu trong `uploads/invoices/` (bị `.htaccess` chặn truy cập trực tiếp là đúng bảo mật), nhưng chưa có endpoint tải/xem có kiểm tra session (`api/invoice_file.php?id=...`) nên người dùng không thể mở lại ảnh hóa đơn khi đối soát thủ công. |
| **Thấp (P3)** | **Không có phân trang (Pagination) & sắp xếp cột** | `api/transactions.php` giới hạn cứng `LIMIT 500`, `invoices` `LIMIT 100`, `admin/logs` `LIMIT 50` (max 200), chưa hỗ trợ phân trang hay lọc theo khoảng ngày tùy chọn. |

---

## 3. Đánh giá Chi tiết về Logic, Kiến trúc, ML & Bảo mật

### 3.1. Điểm mạnh
- **Bảo mật nền vững:**
  - Dùng PDO `ATTR_EMULATE_PREPARES => false` toàn bộ, chống SQL Injection triệt để.
  - Session cookie cấu hình `httponly`, `samesite=Lax`, tự bật `secure` theo HTTPS/`X-Forwarded-Proto`; gọi `session_regenerate_id(true)` khi đăng nhập & đổi mật khẩu.
  - Xác thực lại `is_active` và `role` từ DB trong `require_authenticated_user()` thay vì tin vào session cũ.
  - Chống CSRF bằng `X-CSRF-Token` + `hash_equals` cho mọi request ghi.
  - Chống CSV Formula Injection (`csv_safe_cell()`) trong `api/export.php`.
  - Kiểm tra MIME thực bằng `finfo` khi upload hóa đơn (`api/upload_invoice.php`), lưu file tên ngẫu nhiên bằng `random_bytes(16)`.
  - Chống N+1 subprocess Python khi import CSV/JSON nhờ `classify_batch`.
- **Thiết kế CSDL 3NF chuẩn (`database/schema.sql`):** 17 bảng InnoDB `utf8mb4`, khóa ngoại, `CHECK` constraints, chống trùng nhập liệu bằng `UNIQUE(user_id, external_fingerprint)` và cột ảo `scope_user_id` rất tinh tế để đảm bảo tính duy nhất cho danh mục chuẩn (`user_id IS NULL`).
- **ML trung thực & dễ giải thích (`python/finance_ml.py`):** Thuần Python stdlib (không nặng thư viện), có cơ chế đánh giá thật (5-fold CV, rolling backtest, feedback precision), hiển thị rõ lý do và giới hạn dữ liệu.

### 3.2. Lỗi Logic, Rủi ro Bảo mật & Hạn chế ML cần khắc phục

#### A. Lỗi logic nghiệp vụ (Cần sửa sớm)
1. **Lỗi hiển thị Dropdown Đối soát hóa đơn sau khi đã khớp (`api/transactions.php` + `assets/js/dashboard.js`):**
   - `api/transactions.php` (dòng 103–112) truy vấn `reconcile_candidates` với điều kiện `t.reconcile_status <> 'Matched'`.
   - Khi một hóa đơn đã ở trạng thái `Matched`, giao dịch tương ứng bị loại khỏi `candidates`, khiến dropdown trong `renderReconciliation()` hiển thị `"Chọn giao dịch chi..."` (trống) thay vì hiển thị giao dịch đã khớp. Nên trả kèm thông tin giao dịch đã khớp của hóa đơn (hoặc render text tĩnh khi đã `Matched`).
2. **Lỗi phân tích số tiền thập phân trong OCR (`python/ocr_reconcile.py` dòng 33–35):**
   - Hàm `parse_amount()` dùng `re.sub(r"\D", "", value)` xóa sạch dấu chấm/phẩy. Nếu hóa đơn in `150,000.00` (hoặc `150.000,00`), kết quả sẽ bị nhân 100 lần thành `15,000,000 đ`! Nên tái sử dụng logic `parse_amount()` đã xử lý phần thập phân rất chuẩn của `python/clean_csv.py`.
   - Ngoài ra, `extract_invoice_info()` gọi Tesseract **2 lần/trang** (`image_to_string` + `image_to_data`), làm chậm gấp đôi thời gian OCR; có thể dựng dòng văn bản trực tiếp từ đầu ra của `image_to_data`.
3. **Thổi phồng dự báo chi biến đổi cho danh mục ít phát sinh (`api/forecast.php` dòng 210–255):**
   - `historyStmt` chỉ trả các tháng có phát sinh giao dịch (`> 0`). Khi tính `stats($recentValues)` cho danh mục chỉ chi 1–2 lần trong 6 tháng (ví dụ: Y tế, Mua sắm lớn), các tháng chi `0 đ` bị bỏ qua khỏi mẫu số. Hệ quả: chi `6.000.000 đ` 1 lần trong 6 tháng bị dự báo thành `6.000.000 đ/tháng` thay vì `1.000.000 đ/tháng`.
4. **Tính số dư dự kiến sai ngữ cảnh trong Mô phỏng tháng tới (`api/simulation.php` dòng 60–88):**
   - Khi chọn `scope = 'next_month'`, `estimated_balance = $income - $adjusted` lại lấy `$income` của **tháng đang chọn (`$month`)**. Nếu người dùng đang ở đầu tháng (chưa nhận lương) hoặc xem tháng tương lai, `$income = 0` khiến số dư dự kiến âm rất lớn. Nên dùng trung bình thu nhập 3–6 tháng gần nhất khi mô phỏng `next_month`.
5. **Xóa ví / xóa danh mục chuẩn gây ảnh hưởng toàn vẹn dữ liệu lịch sử:**
   - **Xóa ví (`api/resources.php`):** Vì `transactions.wallet_id` dùng `ON DELETE SET NULL`, xóa ví có giao dịch khiến các lệnh `Transfer` hiện `? → ...` và làm thay đổi tổng số dư ví lịch sử (`opening_balance` mất, giao dịch cũ thành mồ côi). Nên chuyển sang **ẩn/khóa ví (`is_active = FALSE`)** nếu ví đã có giao dịch.
   - **Xóa danh mục chuẩn (`api/admin.php`):** Bảng `budgets` có `ON DELETE CASCADE` theo `category_id`. Admin xóa 1 danh mục chuẩn sẽ **xóa dây chuyền toàn bộ ngân sách tháng của mọi người dùng** thuộc danh mục đó mà không có cảnh báo hay chặn khi đang được sử dụng.
6. **Chuyển đổi dữ liệu không kiểm soát cận trên số tiền:**
   - `api/transactions.php`, `api/transfer.php`, `api/resources.php` chưa kiểm tra cận trên `<= 999_999_999_999_999` (giới hạn `DECIMAL(15,0)`). Nhập số vượt ngưỡng sẽ gây lỗi MySQL 500 thay vì trả về 400 có thông báo rõ ràng.

#### B. Kiến trúc & Hiệu năng Backend
7. **Endpoint `GET` ghi đè CSDL (`api/forecast.php` & `api/dashboard_stats.php`):**
   - Mỗi lần gọi `GET api/forecast.php` đều mở transaction `DELETE` + `INSERT` toàn bộ `expense_forecasts` của tháng đó. Gọi đồng thời từ nhiều tab hoặc đổi tháng liên tục dễ gây **InnoDB deadlock**, đồng thời vi phạm tính chỉ-đọc của HTTP `GET`.
   - `GET api/dashboard_stats.php` cũng chạy `INSERT ... ON DUPLICATE KEY UPDATE` vào `anomaly_alerts` ở mọi lần tải trang.
8. **Subprocess Python không có timeout (`api/bootstrap.php`):**
   - `run_python_script()` gọi `proc_open` đồng bộ không đặt giới hạn thời gian chạy. Nếu file PDF OCR nhiều trang/nặng hoặc Tesseract treo, PHP worker sẽ bị giữ đến hết `max_execution_time`.

#### C. Rủi ro Bảo mật mức trung bình
9. **Rate-limit đăng nhập dễ gây khóa nhầm hàng loạt khi chạy sau Reverse Proxy (`api/auth.php` dòng 67–76):**
   - Điều kiện `AND (entity_id = ? OR ip_address = ?)` lấy `$_SERVER['REMOTE_ADDR']`. Khi triển khai trên Render/Docker/Nginx/Cloudflare (hệ thống đã có kiểm tra `HTTP_X_FORWARDED_PROTO`), mọi người dùng đều dùng chung IP nội bộ của proxy → 10 lần nhập sai từ bất kỳ ai sẽ **khóa đăng nhập toàn hệ thống trong 15 phút**.
   - Ngoài ra, `action=register` chưa có rate-limit chống spam tạo tài khoản.
10. **Cột Đối soát hiển thị "Chưa đối soát" cho cả giao dịch `Thu` và `Transfer`:**
    - Chỉ giao dịch `Chi` mới đối soát hóa đơn được, nhưng giao diện vẫn gắn badge `Chưa đối soát` cho `Thu` và `Chuyển ví` (nên hiển thị `—`).

#### D. Hạn chế của mô-đun Machine Learning (`python/finance_ml.py`)
11. **Phân loại Naive Bayes nhạy dấu tiếng Việt:**
    - `tokenize()` giữ nguyên dấu (`"ăn"` ≠ `"an"`, `"cà phê"` ≠ `"ca phe"`). Nếu người dùng gõ không dấu, mô hình không khớp được nhãn có dấu. Nên trích xuất song song token gốc + token bỏ dấu (Unicode NFKD).
12. **Rò rỉ dữ liệu (Data Leakage) khi đánh giá 5-fold CV (`evaluate_category_model`):**
    - Mảng mẫu không được loại trùng mô tả giống hệt nhau (ví dụ trong dữ liệu seed có hàng trăm giao dịch y hệt `"Ăn uống hàng ngày"`), đồng thời chia fold theo `idx % folds` không phân tầng (stratified), khiến độ chính xác CV bị thổi phồng giả tạo.
13. **Dữ liệu seed chưa thật cân đối (`database/seed.php`):**
    - Vòng lặp tạo 16 giao dịch biến đổi/tháng nhân trực tiếp trên tổng chi tháng (`food`, `travel`) khiến tổng chi tháng của user demo thường gấp ~2 lần thu nhập, buộc hạn mức ngân sách phải nhân `×25`, `×20`, `×12`.

---

## 4. Đánh giá Chi tiết về Giao diện (UI / UX / Responsive / A11y)

### 4.1. Điểm mạnh nổi bật
1. **Hệ thống Design Tokens & Typography bài bản (`tokens.css`, `fonts.css`, `style.css`):**
   - Đóng gói cục bộ 16 file `.woff2` (`Inter` cho bảng/số/UI + `Be Vietnam Pro` cho tiêu đề/văn bản tiếng Việt) cùng Bootstrap 5.3.3, Bootstrap Icons 1.11.3, Chart.js 4.4.4 — chạy **100% offline**, không lệ thuộc CDN.
   - Sử dụng `font-variant-numeric: tabular-nums` cho toàn bộ số tiền/KPI giúp cột số thẳng hàng chuẩn ứng dụng tài chính.
   - Bảng màu kiểm soát tương phản tốt trên cả nền sáng và sidebar tối, phong cách border-first sạch sẽ, không lạm dụng gradient hay hiệu ứng thừa.
   - Đồng bộ màu Chart.js trực tiếp từ CSS tokens (`getChartTheme()`).
2. **Responsive & Mobile-first hiện đại (`responsive.css`):**
   - Dùng **CSS Container Queries (`@container workspace`)** cho lưới KPI/Charts/Wallets/Split giúp bố cục thích ứng theo chiều rộng thực tế vùng nội dung (không bị chật khi có sidebar ở laptop `1024–1280px`), kèm fallback `@supports not`.
   - Phủ đủ **6 mốc breakpoint (`320–375`, `376–480`, `481–767`, `768–1023`, `1024–1439`, `1440+`)**, hỗ trợ `env(safe-area-inset-*)` và màn hình xoay ngang thấp (`max-height: 500px`).
   - Toàn bộ 15 bảng dữ liệu tự chuyển sang **dạng thẻ (Mobile Card)** ở `≤ 767.98px` với nhãn cột `data-label` tự động, có sticky header & sticky cột thao tác trên desktop/tablet.
3. **Accessibility (A11y) & An toàn DOM:**
   - Drawer mobile có `role="dialog"`, `aria-modal`, khóa cuộn nền, **focus trap**, đóng bằng `Escape` và trả focus về nút mở.
   - Auth tabs chuẩn `role="tablist"` hỗ trợ mũi tên trái/phải, `Home`/`End`.
   - 60/60 `<label for>` khớp `id`, nút chạm mobile `≥ 44px`, có `:focus-visible` và `@media (prefers-reduced-motion: reduce)`.
   - Toàn bộ render động trong `dashboard.js` dùng `document.createElement` + `textContent` → **không có lỗ hổng DOM XSS**.
   - Thuật ngữ phía Người dùng đã được giản lược dễ hiểu, tách biệt với thuật ngữ kỹ thuật ở khu vực Quản trị.

### 4.2. Điểm cần cải thiện về Giao diện & Trải nghiệm
| Mức độ | Vấn đề UI/UX | Vị trí & Gợi ý xử lý |
| :---: | :--- | :--- |
| **Cao (P1)** | **Tải lại toàn bộ workspace (10 API) sau mỗi thao tác nhỏ** | `refreshUserWorkspace()` trong `dashboard.js` gọi đồng thời `dashboard_stats`, `forecast`, `transactions`, 6 API `resources`, `anomaly` và hủy/vẽ lại cả 4 biểu đồ mỗi khi thêm/xóa 1 giao dịch hay 1 mục kế hoạch → gây giật biểu đồ và tốn tải server. Nên chỉ reload đúng phần dữ liệu bị ảnh hưởng (ví dụ thêm/sửa tag chỉ reload `tags`). |
| **Cao (P1)** | **Thiếu trạng thái Loading / chống bấm đúp ở đa số form** | `setButtonLoading()` mới gắn ở Đăng nhập, Đăng ký, 3 modal Upload và nút Làm mới Admin. Các form còn lại (Thêm/Sửa giao dịch, Ví, Chuyển tiền, Ngân sách, Định kỳ, Mục tiêu, Danh mục, Tag, Mô phỏng, Đổi mật khẩu, Admin form, nút Retrain) chưa khóa nút khi đang gửi API → dễ bị double-submit. |
| **Trung bình (P2)** | **Thông báo thành công/lỗi bị khuất khi cuộn trang** | `#errorBox` và `#successBox` đặt cố định ở đầu `.app-content`. Khi người dùng đang ở cuối trang (Kế hoạch, Nhật ký Admin...) thực hiện thao tác, thông báo nằm ngoài vùng nhìn thấy. Nên chuyển sang **Toast nổi góc màn hình** (tự ẩn sau 4–5 giây đối với thông báo thành công). |
| **Trung bình (P2)** | **Biểu đồ không cập nhật cấu hình trục gọn khi đổi kích thước màn hình** | `renderCharts()` chỉ tính `isCompactViewport = window.innerWidth <= 480` tại thời điểm vẽ; sự kiện `resize` chỉ gọi `chart.resize()` nên xoay màn hình điện thoại hoặc thu nhỏ cửa sổ không tự chuyển sang định dạng rút gọn `20tr/500k`. |
| **Trung bình (P2)** | **Dùng `window.confirm()` mặc định của trình duyệt khi xóa** | Toàn bộ nút xóa dùng hộp thoại hệ thống thô, không đồng bộ với thẩm mỹ ứng dụng. Nên tạo 1 Bootstrap Confirm Modal dùng chung. |
| **Thấp (P3)** | **Một số chi tiết UX nhỏ chưa nhất quán** | - `#accountResult` trong Modal Tài khoản chưa phân màu xanh/đỏ theo thành công/lỗi.<br>- Thay đổi `#typeFilter` ở Sổ giao dịch chưa tự lọc và thiếu nút "Xóa lọc".<br>- Mã nguồn Frontend tập trung trong 1 file `dashboard.js` (2.253 dòng) & `index.html` (847 dòng) — nên tách thành ES Modules khi mở rộng. |

---

## 5. Vệ sinh Kho mã nguồn (Housekeeping)
- Trong thư mục `uploads/csv/` hiện còn 2 file CSV chưa được xóa (`42f294ab4a25905952075cf74baf7d3c.csv`, `74d183bcf3ccff9a421f61d50048aeae.csv`, không nằm trong Git) còn sót lại từ trước khi thêm `finally { unlink() }`; nên dọn sạch.
- `docs/UI_REDESIGN_LOG.md` vẫn ghi GĐ 8 là *"chưa commit"* trong khi Git đã có commit `fd8d558 gd8` và `6c6a6cb phase2`; nên cập nhật lại cho khớp lịch sử Git.

---

## 6. Lộ trình Cải thiện Đề xuất (Theo thứ tự ưu tiên)

### Ưu tiên 1 — Nên làm ngay (tác động trực tiếp đến tính đúng & trải nghiệm)
1. **Sửa dropdown đối soát hóa đơn đã `Matched`** (`api/transactions.php` + `dashboard.js`) và chỉ hiển thị trạng thái đối soát cho giao dịch `Chi`.
2. **Sửa `parse_amount()` & bỏ gọi Tesseract 2 lần** trong `python/ocr_reconcile.py`.
3. **Bổ sung nút Sửa (Edit Modal)** tối thiểu cho **Mục tiêu tiết kiệm** (`saved_amount`, `status`), **Ngân sách**, **Khoản định kỳ** và **Ví**.
4. **Sửa công thức trung bình biến đổi** trong `api/forecast.php` (chia theo đủ số tháng lịch sử thay vì chỉ các tháng `> 0`) và nguồn thu nhập tham chiếu trong `api/simulation.php`.
5. **Chỉnh cơ chế rate-limit đăng nhập** (`api/auth.php`) không khóa chung toàn bộ người dùng theo IP proxy, và thêm rate-limit cho `register`.

### Ưu tiên 2 — Nâng chất lượng sản phẩm
6. **Gắn kết `Tags` vào Sổ giao dịch** (chọn tag khi thêm/sửa, hiển thị chip tag, lọc theo tag).
7. **Bảo vệ toàn vẹn khi xóa Ví / Danh mục chuẩn** (chuyển xóa ví có giao dịch sang vô hiệu hóa `is_active = FALSE`; chặn hoặc cảnh báo khi Admin xóa danh mục đang gắn ngân sách).
8. **Chống double-submit toàn cục** bằng `setButtonLoading()` cho mọi form + chuyển `#successBox`/`#errorBox` sang Toast + thay `window.confirm()` bằng Modal xác nhận.
9. **Tối ưu `refreshUserWorkspace()`** chỉ tải lại phần bị ảnh hưởng; tách ghi DB khỏi `GET api/forecast.php` (chỉ cập nhật cache khi dữ liệu đổi hoặc khi nhấn "Tính lại").

### Ưu tiên 3 — Nâng cấp Machine Learning & Bảo trì dài hạn
10. **Hỗ trợ tiếng Việt không dấu** trong `python/finance_ml.py` (`tokenize()` bổ sung token bỏ dấu) và chống trùng lặp/data leakage trong `evaluate_category_model()`.
11. **Thêm endpoint xem ảnh hóa đơn có xác thực** (`api/invoice_file.php`) và phân trang server-side cho Sổ giao dịch / Nhật ký Admin.
12. **Tách `assets/js/dashboard.js`** thành các ES module nhỏ gọn (`api.js`, `ui.js`, `charts.js`, `user.js`, `admin.js`).

---

## 7. Nhật ký Nâng cấp Đã Thực Hiện (2026-12-24)

Sau khi thống nhất đánh giá, các hạng mục P1, P2 và phần lớn P3 đã được triển khai trực tiếp vào mã nguồn:

- [x] **OCR (`python/ocr_reconcile.py`):** Chuẩn hóa `parse_amount()` bằng `Decimal` (xử lý đúng số thập phân `.00`/`,00`) và gộp chỉ gọi Tesseract **1 lần/trang** qua `image_to_data`.
- [x] **Machine Learning (`python/finance_ml.py`, `python/test_finance_ml.py`):** Hỗ trợ phân loại **tiếng Việt không dấu** (`strip_accents()`), lọc stop-word có dấu, khử trùng lặp và chia fold phân tầng (stratified) khi đánh giá 5-fold CV (12/12 unit test PASS).
- [x] **Bảo mật & Ổn định PHP (`api/bootstrap.php`, `api/auth.php`, `api/admin.php`, `api/resources.php`, `api/transfer.php`, `api/import_json.php`):**
  - Thêm `parse_money_amount()` kiểm soát cận trên `DECIMAL(15,0)` thống nhất trên mọi API tài chính.
  - Thêm timeout cho subprocess Python trong `run_python_script()`.
  - Tách ngưỡng rate-limit đăng nhập theo email (10 lần/15p) và theo IP (50 lần/15p) tránh khóa nhầm sau proxy; thêm rate-limit cho `register` (10 lần/60p/IP).
  - Bảo vệ toàn vẹn dữ liệu khi xóa: ví đã có giao dịch được **lưu trữ mềm** (`is_active = FALSE`) kèm nút **Khôi phục**; chặn Admin xóa danh mục chuẩn đang gắn giao dịch/ngân sách (`409 Conflict`).
- [x] **Sửa logic nghiệp vụ (`api/transactions.php`, `api/forecast.php`, `api/simulation.php`, `api/invoice_file.php`):**
  - Trả kèm giao dịch đã khớp cho hóa đơn `Matched` & hiển thị rõ trên UI; bổ sung endpoint có xác thực `api/invoice_file.php` và nút **Xem** hóa đơn gốc.
  - Gắn kết hoàn chỉnh **Tags (`transaction_tags`)** vào thêm/sửa/hiển thị/lọc Sổ giao dịch.
  - Sửa công thức dự báo biến đổi chia đủ cửa sổ tháng lịch sử (tính cả tháng chi `0 đ`) và chỉ ghi lại `expense_forecasts` khi dữ liệu thay đổi để giảm ghi thừa & tránh deadlock đa tab.
  - Mô phỏng `next_month` dùng thu nhập trung bình 3 tháng hoàn chỉnh gần nhất làm mốc tham chiếu.
- [x] **Nâng cấp Giao diện & UX (`index.html`, `assets/css/style.css`, `assets/js/dashboard.js`):**
  - Bổ sung modal `#editResourceModal` cho phép **Sửa** đầy đủ **Mục tiêu tiết kiệm, Ngân sách, Khoản định kỳ (kèm `end_date` & bật/tắt), Ví, và Danh mục cá nhân**.
  - Bổ sung hệ thống **Toast nổi góc màn hình** (`#appToastStack`), **Modal xác nhận** (`#confirmModal`) thay thế toàn bộ `window.confirm()`, khóa nút chống double-submit (`withButtonLoading`) cho toàn bộ form/nút Retrain.
  - Tối ưu reload theo phạm vi (`refreshAfterPlanningChange`), tự động lọc theo loại/thẻ + nút đặt lại bộ lọc, đồng bộ Chart.js compact mode khi xoay/đổi kích thước màn hình, chỉ hiển thị trạng thái đối soát cho giao dịch `Chi`, và dọn 2 file CSV rác trong `uploads/csv/`.

