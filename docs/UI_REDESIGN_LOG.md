# Nhật ký nâng cấp giao diện FinGuard (`ui-redesign`)

- **Nhánh phát triển:** `ui-redesign` (nhánh `main` đang deploy giữ nguyên cho đến khi hoàn tất Giai đoạn 7 — Cách A).
- **Quy ước làm việc:** Sửa từng giai đoạn trên `ui-redesign` → người dùng kiểm tra duyệt → commit & push mốc lên `origin/ui-redesign` → sang giai đoạn kế tiếp.
- **Nguyên tắc bảo toàn chức năng:** Không đổi `id`, `name`, `data-section`, `data-bs-*` đang gắn với `assets/js/dashboard.js` và API PHP.

---

## Tổng quan tiến độ

| Giai đoạn | Nội dung chính | Trạng thái | Commit |
| :--- | :--- | :--- | :--- |
| **GĐ 0** | Tạo nhánh `ui-redesign` và đẩy lên `origin/ui-redesign` | ✅ Hoàn tất | *(khởi tạo từ `2a537ed`)* |
| **GĐ 1** | Font local (`Inter` + `Be Vietnam Pro`), vendor offline, Design Tokens, Typography & bỏ gradient/hiệu ứng thừa | ✅ Hoàn tất | `cb445b8` |
| **GĐ 2** | 6 nhóm Breakpoints (`320–1440+`), Container Queries cho `.app-main`, KPI/Topbar/`month-control`, safe-area & xoay ngang | ✅ Hoàn tất | `a62e0a5` |
| **GĐ 3** | Sidebar Drawer hoàn chỉnh (`Escape`, focus trap, khóa scroll, resize, `aria-*`), touch target ≥ 44px, A11y Auth tabs & contrast | ✅ Hoàn tất | `a62e0a5` |
| **GĐ 4** | Chuẩn hóa Form (label Admin & Account modal, bỏ `col-*` cứng & inline style, input states) + 5 Modal tối ưu mobile & upload preview | ✅ Hoàn tất | `c936992` |
| **GĐ 5** | Bảng dữ liệu Mobile (sticky header, dạng card/ưu tiên cột cho 4 bảng nhiều cột, chống tràn text) | ✅ Hoàn tất | `a2cc449` |
| **GĐ 6** | Chuẩn hóa Loading/Skeleton, Empty state, Error/Warning/Info hierarchy + đồng bộ màu Chart.js từ CSS tokens | ✅ Hoàn tất | `b483f36` |
| **GĐ 7** | Kiểm định toàn vẹn (DOM ID, Label, Font, CSS, JS, PHP), thêm cache-busting & Merge đợt 1 lên `main` | ✅ Hoàn tất | *(đã gộp lên `main`)* |
| **GĐ 8** | Sửa canvas `320px`, giản lược thuật ngữ Người dùng, kiểm thử bảng thật/Admin & bỏ lỗi console `401` kỳ vọng | 🟡 Đã sửa trên `ui-redesign` — chờ bạn commit & merge `main` | *(chưa commit)* |

---

## Chi tiết các giai đoạn đã thực hiện

### Giai đoạn 0 — Khởi tạo nhánh an toàn
- Nhánh `ui-redesign` đã tách từ `main` (`2a537ed`) và liên kết với `origin/ui-redesign`.
- Nhánh `main` không bị thay đổi.

### Giai đoạn 1 — Nền móng: Font local, Offline Vendor, Design Tokens & Typography (2026-12-24)

**File mới tạo:**
- `assets/fonts/` (16 file `.woff2`):
  - `inter-vietnamese-{400,500,600,700}.woff2` + `inter-latin-{400,500,600,700}.woff2`
  - `be-vietnam-pro-vietnamese-{400,500,600,700}.woff2` + `be-vietnam-pro-latin-{400,500,600,700}.woff2`
- `assets/vendor/` (chạy offline 100%, khớp phiên bản gốc):
  - `bootstrap/bootstrap.min.css`, `bootstrap/bootstrap.bundle.min.js` (v5.3.3)
  - `bootstrap-icons/bootstrap-icons.min.css` + `fonts/bootstrap-icons.{woff2,woff}` (v1.11.3)
  - `chartjs/chart.umd.min.js` (v4.4.4)
- `assets/css/fonts.css`: khai báo `@font-face` có `unicode-range` riêng cho `vietnamese` và `latin`, `font-display: swap`.
- `assets/css/tokens.css`: hệ thống Design Tokens toàn cục (`--bg-*`, `--ink*`, `--line*`, `--brand*`, `--income*`, `--expense*`, `--warning*`, `--info*`, `--chart-*`, `--font-ui`, `--font-heading`, typography scale cho page-title/heading/subheading/body/table/table-head/label/caption/btn/alert/kpi, spacing `--space-1..10`, radius hierarchy `--radius-xs..xl`, shadows, control heights, safe-area vars, và override biến Bootstrap `--bs-*`).

**File đã chỉnh sửa:**
- `index.html`:
  - Thêm `viewport-fit=cover` vào `<meta name="viewport">`.
  - Thay toàn bộ link CDN (Bootstrap, Bootstrap Icons, Chart.js) sang đường dẫn local `assets/vendor/...`.
  - Nạp lần lượt `assets/css/fonts.css` → `assets/css/tokens.css` → `assets/css/style.css`.
  - Giữ nguyên 100% DOM, `id`, `name`, và logic JS.
- `assets/css/style.css`:
  - Xóa `@import` Google Fonts `Plus Jakarta Sans`.
  - Áp dụng `--font-ui` (`Inter`) cho dashboard/bảng/form/control/số (`tabular-nums`) và `--font-heading` (`Be Vietnam Pro`) cho tiêu đề và đoạn văn tiếng Việt, fallback `Arial, sans-serif`.
  - Xóa font-size rải rác (`.7rem`, `.74rem`, `.76rem`...), nâng chữ phụ sidebar và tiêu đề bảng lên mức dễ đọc và đạt độ tương phản tốt hơn.
  - Bỏ các gradient trang trí ở `.auth-shell`, `.auth-brand-pane`, `.brand-mark`, `.user-avatar`, `.wallet-card`, `.insight-banner`.
  - Giảm bo góc (auth 22px → 12px, card 16px → 10px, button 8px, input 6px để tách phân cấp).
  - Bỏ hiệu ứng `.kpi-card:hover { transform: translateY(-2px) }`.
  - Thêm `@media (prefers-reduced-motion: reduce)`.

**Chưa làm ở GĐ 1 (để dành cho GĐ 2–6):**
- 6 mốc breakpoint & Container Queries (GĐ 2).
- Sidebar drawer A11y & focus trap (GĐ 3).
- Sửa lưới form/modal & bỏ inline styles (GĐ 4).
- Bảng mobile card/sticky (GĐ 5).
- Skeleton/empty/alert & chart tokens trong JS (GĐ 6).

### Giai đoạn 2 — Responsive 6 mốc, Container Queries, Safe Area & Xoay ngang (2026-12-24)

**File mới tạo:**
- `assets/css/responsive.css`:
  - Thiết lập `container-type: inline-size; container-name: workspace;` trên `.app-main` (kèm fallback `@supports not`).
  - Xây lưới thích ứng theo chiều rộng thực tế vùng làm việc (không phụ thuộc mù quáng vào viewport Bootstrap):
    - `.kpi-grid-5`: 1 cột (`<376px`) → 2 cột (`376–679px`) → 3 cột (`680–979px`, tránh 5 cột chật trên laptop `1024–1219px`) → 5 cột (`>=980px`).
    - `.kpi-grid-4`: 1 cột → 2 cột → 4 cột (`>=760px`).
    - `.kpi-grid-6`: 1 cột → 2 cột → 3 cột (`600–1059px`) → 6 cột (`>=1060px`).
    - `.charts-grid-top`, `.charts-grid-bottom`, `.split-grid-2`, `.split-grid-5-7`, `#walletCardsGrid`: tách 1/2/3 cột theo bề rộng thực tế của `workspace`.
  - Bao phủ đầy đủ **6 nhóm breakpoint**: `320–375px`, `376–480px`, `481–767px`, `768–1023px`, `1024–1439px` (sidebar gọn `236px`), `1440px+` (sidebar `268px`).
  - Nâng ngưỡng drawer sidebar từ `991.98px` lên `1023.98px` cho khớp nhóm `768–1023px` (tablet) và `1024–1439px` (laptop).
  - Sửa Topbar & `month-control`: ở `<=480px` chuyển `#userTopbarTools` sang lưới 2 cột (ô tháng full-width dòng 1, 2 nút chia đều dòng 2 — không tràn ở `320px`); ở `<=375px` ẩn `#topbarSubtitle` cho gọn chiều cao.
  - Bổ sung `env(safe-area-inset-*)` cho `.auth-shell`, `.app-topbar`, `.app-content`, `.app-sidebar`, `.sidebar-footer`.
  - Xử lý xoay ngang / viewport chiều cao thấp (`max-height: 500px` & `orientation: landscape`): bỏ `sticky` trên topbar, thu gọn padding và chiều cao biểu đồ.

**File đã chỉnh sửa:**
- `index.html`:
  - Nạp `assets/css/responsive.css` sau `style.css`.
  - Đổi `d-lg-none` sang `.mobile-menu-toggle` và `.auth-mobile-brand` để khớp ngưỡng `1024px`.
  - Gắn `.topbar-lead`, `.topbar-title-wrap`, `.topbar-tools` cho topbar.
  - Thay các wrapper lưới KPI/Charts/Wallets/Planning/Forecast/Admin Overview sang các class Container Query (`.kpi-grid-*`, `.charts-grid-*`, `.split-grid-*`), giữ nguyên toàn bộ `id`, `name`, và logic JS.
- `assets/css/style.css`:
  - Gỡ 2 block `@media` cũ (`991.98px`, `575.98px`) đã được chuyển sang và mở rộng đầy đủ tại `assets/css/responsive.css`.

### Giai đoạn 3 — Sidebar Drawer hoàn chỉnh & Accessibility (2026-12-24)

**File đã chỉnh sửa:**
- `index.html`:
  - Auth tabs: bổ sung `aria-label` trên `tablist`; thêm `role="tab"`, `aria-selected`, `aria-controls`, `tabindex` cho `#showLoginTabBtn`/`#showRegisterTabBtn`; thêm `role="tabpanel"` & `aria-labelledby` cho `#loginForm`/`#registerForm`; thêm `aria-pressed="false"` cho `#toggleLoginPassword`.
  - Sidebar & Mobile menu: bổ sung `aria-controls="appSidebar"` & `aria-expanded="false"` cho `#mobileMenuBtn` (bỏ `btn-sm` để đạt kích thước bấm ≥ 44×44px); thêm nút `#closeSidebarBtn` trong `.sidebar-brand`; thêm `aria-label` cho sidebar/nav và `aria-current="page"` cho mục đang chọn; đánh dấu `aria-hidden="true"` cho icon trang trí.
- `assets/css/tokens.css`, `assets/css/style.css`, `assets/css/responsive.css`:
  - Nâng độ tương phản chữ phụ: `--muted` (`#4b5563`), `--sidebar-muted` (`#cbd5e1`), `--sidebar-section` (`#a8b3c4`), và nút "Thoát" `.btn-outline-danger` trên nền sidebar tối.
  - Thêm `body.drawer-open` để khóa cuộn nền khi mở drawer, `visibility: hidden` khi đóng để không bị Tab lạc vào sidebar ẩn.
  - Tăng kích thước bấm chạm (`>= 44px`) trên `<= 1023.98px` cho `#mobileMenuBtn`, `#closeSidebarBtn`, `.sidebar-link`, `.auth-tab-btn`, `#toggleLoginPassword`, nút footer sidebar.
  - Làm nổi bật rõ hơn mục active trong sidebar (thêm viền mảnh + chấm tròn chỉ thị bên phải ngoài nền và thanh trái).
  - Bổ sung vòng focus bàn phím rõ ràng (`:focus-visible`) cho cả nền sáng và sidebar tối.
- `assets/js/dashboard.js`:
  - Viết hoàn chỉnh `openMobileSidebar()`, `closeMobileSidebar({ restoreFocus })`, `handleDrawerKeydown()` (đóng bằng `Escape`, focus trap `Tab`/`Shift+Tab` trong drawer, tự đóng khi resize vượt `>= 1024px`, tự đóng khi mở modal Tài khoản hoặc đăng xuất).
  - Nâng cấp bộ chuyển tab đăng nhập/đăng ký cập nhật `aria-selected`, `tabindex` và hỗ trợ phím mũi tên trái/phải, `Home`/`End`.
  - Cập nhật `aria-current="page"` trong `switchSection()` và `aria-pressed`/`aria-label` khi ẩn/hiện mật khẩu.

### Giai đoạn 4 — Chuẩn hóa Form, Planning, Xóa inline style & Tối ưu 5 Modal (2026-12-24)

**File đã chỉnh sửa:**
- `index.html`:
  - Xóa sạch toàn bộ 8 `style="..."` inline (auth lead/footnote, email sidebar, footer actions, filter select/search, scroll bảng danh mục, lọc log admin) → thay bằng CSS class chuẩn.
  - Bổ sung đầy đủ `<label for="...">` + `id="..."` cho tất cả form trước đây chỉ dùng placeholder: 5 form trong **Ngân sách & Kế hoạch**, **Ví & Chuyển tiền**, **Mô phỏng What-if**, 3 form **Admin** (Tạo tài khoản, Danh mục chuẩn, Nhãn ML), **Modal Tài khoản** và **Modal JSON**.
  - Thay `col-4/col-3/col-2` cứng ở Planning bằng `.planning-form` (lưới thích ứng 1 cột trên `<=480px`), thay `col-6` cứng ở Giao dịch, Ví, Mô phỏng và Modal Sửa giao dịch thành `col-12 col-sm-6`.
  - Làm rõ ngữ cảnh nút ngắn trên mobile (`Lưu` → `Lưu ngân sách` / `Lưu họ tên`, `Thêm` → `Thêm định kỳ` / `Thêm mục tiêu` / `Thêm danh mục`, `Tạo` → `Tạo tài khoản`, `Lọc` → `Lọc giao dịch`).
  - Nâng cấp 5 modal (`accountModal`, `editTransactionModal`, `csvModal`, `invoiceModal`, `jsonModal`) với `modal-dialog-centered modal-dialog-scrollable` và vùng `.upload-dropzone` kéo-thả + preview cho 3 modal upload.
- `assets/css/style.css` & `assets/css/responsive.css`:
  - Chuẩn hóa trạng thái form control: `:disabled`, `.is-invalid`/`:user-invalid`, `.form-help`, `.form-feedback-error`, `.btn[aria-busy="true"]`.
  - Thêm style cho `.planning-form`, `.filter-bar`, `.upload-dropzone`, `.upload-preview`.
  - Trên mobile (`<= 480px`): toàn bộ form Planning/Filter/Profile/Admin chuyển 1 cột gọn gàng; footer modal tự xếp dọc full-width (nút hành động chính lên trước, cao ≥ 44px) kèm padding `safe-area-inset-bottom`.
- `assets/js/dashboard.js`:
  - Xóa 3 dòng `.style.*` cứng (`barWrap.style.height`, `btn.style.fontSize`, `roleSelect.style.width`) → thay bằng CSS class (chỉ giữ `bar.style.width` cho thanh tiến độ dữ liệu động) và thêm `aria-label` cho select vai trò.
  - Bổ sung `initUploadDropzones()` & `renderUploadPreview()` hỗ trợ kéo-thả file, hiển thị tên/dung lượng/ảnh thumbnail (cho hóa đơn OCR) và nút `Bỏ chọn`.
  - Nâng cấp `submitUpload()` tự khóa nút + hiển thị trạng thái đang xử lý + đổi màu kết quả thành công/lỗi rõ ràng.

### Giai đoạn 5 — Tối ưu Bảng dữ liệu (Sticky Header, Sticky Action & Mobile Card) (2026-12-24)

**File đã chỉnh sửa:**
- `index.html`:
  - Nâng cấp toàn bộ 15 bảng dữ liệu (đặc biệt 4 bảng nhiều cột: *Sổ giao dịch, Tài khoản, Nhật ký kiểm toán, Dự báo ML* cùng *Hóa đơn OCR, Cảnh báo bất thường, Nhật ký lỗi, Ngân sách, Định kỳ, Mục tiêu, Danh mục, Nhãn ML*) với `.table-shell`, `.table-mobile-cards`, `.table-sticky-actions`.
  - Khai báo ưu tiên cột `data-priority="primary|low|actions"` và chống tràn text dài `data-wrap="true"` ngay trên `<th>`.
- `assets/css/style.css`:
  - Thiết lập `.table-shell` cuộn mượt có **Sticky `<thead>`** (`position: sticky; top: 0`).
  - Thiết lập **Sticky cột Thao tác bên phải** (`.table-sticky-actions`) ở `>= 768px` khi bảng cuộn ngang.
  - Bổ sung `.cell-wrap` (`max-width: 280px; overflow-wrap: anywhere`) để JSON/chi tiết/lý do/mô tả dài không làm giãn vỡ chiều ngang bảng.
- `assets/css/responsive.css`:
  - Ở `<= 767.98px`: tự chuyển toàn bộ `.table-mobile-cards` thành **danh sách thẻ (Card)** có nhãn cột tự động `td::before { content: attr(data-label); }`, nhấn mạnh cột ưu tiên (`.cell-primary`), xếp cột nội dung dài (`.cell-wrap`) theo chiều dọc dễ đọc, tách thanh nút thao tác (`.cell-actions`) rõ ràng ở đáy thẻ (và ẩn ô thao tác rỗng).
  - Ở `320–375px`: nút thao tác trong thẻ chuyển full-width cao ≥ `44px` đạt chuẩn chạm.
- `assets/js/dashboard.js`:
  - Thêm hàm dùng chung `applyResponsiveTableLabels(tbody)` tự đồng bộ `data-label`, `cell-primary`, `cell-low`, `cell-actions`, `cell-wrap` và `table-empty-row` từ `<thead>` cho toàn bộ 15 bảng mỗi khi render dữ liệu.

### Giai đoạn 6 — Trạng thái Loading/Skeleton, Empty State, Alert Hierarchy & Chart Tokens (2026-12-24)

**File đã chỉnh sửa:**
- `assets/css/tokens.css`:
  - Hoàn thiện bộ biến màu Chart (`--chart-income-fill`, `--chart-expense-fill`, `--chart-surface`, `--chart-cat-1..7`).
- `assets/css/style.css`:
  - Xây dựng phân cấp thông báo `.app-alert` rõ ràng cho 4 mức độ: `danger` (Lỗi nghiêm trọng), `warning` (Cảnh báo), `info` (Thông tin), `success` (Thành công) với viền trái 4px, icon riêng, tiêu đề phân cấp và nút đóng.
  - Chuẩn hóa huy hiệu trạng thái `.status-badge` (`status-success`, `status-warning`, `status-danger`, `status-info`, `status-neutral`) dùng 100% biến màu token thay vì màu Bootstrap rời rạc.
  - Thêm hệ thống **Skeleton loader** (`.skeleton`, `.skeleton-line`, `.skeleton-row-wrap`) tự tắt animation khi bật `prefers-reduced-motion`.
  - Thêm component **Empty State** chuyên dụng (`.empty-state`, `.empty-state-compact`, `.chart-empty-overlay`) và `.btn-spinner`.
- `assets/js/dashboard.js`:
  - Xóa mảng màu `palette` và toàn bộ màu hard-code trong `renderCharts()` → thay bằng `getChartTheme()` đọc động từ CSS Tokens (`getComputedStyle`) kèm font `Inter` chuẩn.
  - Nâng cấp `setAuthAlert`, `setError`, `setSuccess` bằng `renderStructuredAlert()` có phân cấp tiêu đề, icon và nút đóng.
  - Thêm `setButtonLoading(btn, isLoading, text)` có spinner inline và áp dụng cho Đăng nhập, Đăng ký, Upload CSV/JSON/OCR và nút Làm mới Admin.
  - Thêm `renderTableSkeleton()` khi tải dữ liệu User/Admin workspace và `createEmptyStateNode()` / `renderTableEmptyState()` / `setChartEmpty()` cho **toàn bộ 4 biểu đồ Dashboard, Ví, 5 khối Planning, Giao dịch, Hóa đơn, Dự báo, Bất thường và 7 bảng Admin**.

### Giai đoạn 7 — Kiểm định toàn vẹn cuối cùng & Chuẩn bị Merge lên `main` (2026-12-24)

**Thay đổi cuối trước khi deploy:**
- `index.html`: thêm tham số cache-busting `?v=20261224` cho `fonts.css`, `tokens.css`, `style.css`, `responsive.css`, `dashboard.js` để trình duyệt người dùng trên trang deploy nhận ngay giao diện và font mới sau khi cập nhật.

**Kết quả kiểm định tự động (100% PASS):**
- Khớp DOM `getElementById` giữa `dashboard.js` → `index.html`: **PASS (129/129 ID khớp)**, không sót hoặc hỏng hook JS nào.
- Liên kết `<label for="...">` → `id`: **PASS (60/60 label hợp lệ)**.
- Kiểm tra trùng lặp `id` trong `index.html`: **PASS (0 trùng lặp)**.
- Kiểm tra cú pháp JS (`node --check assets/js/dashboard.js`): **PASS**.
- Cân bằng ngoặc `{}` trên 4 file CSS (`fonts.css`, `tokens.css`, `style.css`, `responsive.css`): **PASS (4/4)**.
- Kiểm tra đủ 16 file font local `.woff2` (`Inter` + `Be Vietnam Pro` bản `vietnamese` + `latin` 400–700): **PASS (16/16 tồn tại)**.
- Kiểm tra không còn phụ thuộc CDN ngoài (`http://`/`https://`) trong HTML & CSS: **PASS (0 link ngoài)**.
- Kiểm tra 6 nhóm breakpoint (`320–375`, `376–480`, `481–767`, `768–1023`, `1024–1439`, `1440+`), `@container workspace`, `env(safe-area-inset-*)` (trong `tokens.css`) và `orientation: landscape`: **PASS**.
- Kiểm tra cú pháp PHP (`php -l`) toàn bộ `api/`, `config/`, `database/`: **PASS**.

**Ghi chú kiểm thử trực quan sau khi deploy:**
- Vì máy local hiện không bật MySQL (chưa có `.env`), sau khi gộp lên `main` và trang deploy hoàn tất build, hãy đăng nhập tài khoản test (User + Admin) và bấm kiểm tra nhanh đủ 6 mốc `320px–1440px+` (kèm tắt mạng thử font local). Nếu cần quay lại bản cũ ngay lập tức, dùng lệnh `git revert -m 1 HEAD && git push origin main`.

### Giai đoạn 8 — Tinh chỉnh Canvas 320px, Giản lược thuật ngữ Người dùng, Bảng Admin & Giảm 401 Console (2026-12-24)

**File đã chỉnh sửa:**
- `api/auth.php`:
  - Thêm endpoint `GET api/auth.php?action=session` trả `200 OK` với `{"authenticated": false, "user": null}` khi khách chưa đăng nhập (và xác thực đầy đủ qua `require_authenticated_user(false)` khi đã có session).
  - Giữ nguyên `GET api/auth.php?action=me` trả `401` khi chưa đăng nhập để bảo toàn 100% chuẩn kiểm thử RBAC.
- `assets/css/style.css` & `assets/css/responsive.css`:
  - Khóa tràn `<canvas>` ở màn hình `320px`: thêm `min-width: 0; max-width: 100%; overflow: hidden` trên `.chart-wrap`, `.surface-card`, `.surface-card .card-body` và `max-width: 100% !important` trên `.chart-wrap canvas`.
  - Tinh chỉnh `.form-select` trong thẻ mobile (`.table-mobile-cards`) cho bảng Admin Tài khoản (`roleSelect` không ép nhãn cột) và bảng Hóa đơn (`cell-wrap` full-width).
- `assets/js/dashboard.js`:
  - Thêm `formatCompactVnd()` (`20tr`, `500k`, `0đ`) cho trục số Chart.js trên màn hình `<= 480px`, giảm cỡ chữ tick/legend (`10–11px`), giới hạn `maxTicksLimit: 4` và thêm debounce `chart.resize()` khi đổi kích thước trình duyệt để 4 biểu đồ hiển thị sắc nét, không bị bóp méo hay tràn ở `320px`.
  - Đổi kiểm tra phiên khởi động sang `api/auth.php?action=session` → hết sạch lỗi đỏ `401 (Unauthorized)` kỳ vọng trên Console khi mở trang chưa đăng nhập.
  - Giản lược thuật ngữ kỹ thuật ở phía Người dùng (bỏ `OLS`, `z=`, `ML`, `3 lớp` trong nhãn/gợi ý người dùng; giữ nguyên thuật ngữ kỹ thuật chuẩn ở khu vực Quản trị).
- `index.html`:
  - Giản lược thuật ngữ kỹ thuật ở màn hình Đăng nhập, Sidebar Người dùng, Tổng quan, Sổ giao dịch, Hóa đơn, Dự báo và 3 Modal nhập liệu (bỏ *Least Privilege, CSRF Token, Cookie HttpOnly, Audit Logging, Naive Bayes, Modified Z-score (MAD), What-if, Precision, OCR/Tesseract* ở phần hiển thị cho Người dùng phổ thông; giữ nguyên phần Quản trị).
  - Nâng cache-busting lên `?v=20261224-2`.
