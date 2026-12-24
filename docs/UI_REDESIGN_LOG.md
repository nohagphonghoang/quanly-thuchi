# Nhật ký nâng cấp giao diện FinGuard (`ui-redesign`)

- **Nhánh phát triển:** `ui-redesign` (nhánh `main` đang deploy giữ nguyên cho đến khi hoàn tất Giai đoạn 7 — Cách A).
- **Quy ước làm việc:** Sửa từng giai đoạn trên `ui-redesign` → người dùng kiểm tra duyệt → commit & push mốc lên `origin/ui-redesign` → sang giai đoạn kế tiếp.
- **Nguyên tắc bảo toàn chức năng:** Không đổi `id`, `name`, `data-section`, `data-bs-*` đang gắn với `assets/js/dashboard.js` và API PHP.

---

## Tổng quan tiến độ

| Giai đoạn | Nội dung chính | Trạng thái | Commit |
| :--- | :--- | :--- | :--- |
| **GĐ 0** | Tạo nhánh `ui-redesign` và đẩy lên `origin/ui-redesign` | ✅ Hoàn tất | *(khởi tạo từ `2a537ed`)* |
| **GĐ 1** | Font local (`Inter` + `Be Vietnam Pro`), vendor offline, Design Tokens, Typography & bỏ gradient/hiệu ứng thừa | ✅ Hoàn tất | `Phase 1 commit` |
| **GĐ 2** | 6 nhóm Breakpoints (`320–1440+`), Container Queries cho `.app-main`, KPI/Topbar/`month-control`, safe-area & xoay ngang | ⬜ Chưa làm | — |
| **GĐ 3** | Sidebar Drawer hoàn chỉnh (`Escape`, focus trap, khóa scroll, resize, `aria-*`), touch target ≥ 44px, A11y Auth tabs & contrast | ⬜ Chưa làm | — |
| **GĐ 4** | Chuẩn hóa Form (label Admin & Account modal, bỏ `col-*` cứng & inline style, input states) + 5 Modal tối ưu mobile & upload preview | ⬜ Chưa làm | — |
| **GĐ 5** | Bảng dữ liệu Mobile (sticky header, dạng card/ưu tiên cột cho 4 bảng nhiều cột, chống tràn text) | ⬜ Chưa làm | — |
| **GĐ 6** | Chuẩn hóa Loading/Skeleton, Empty state, Error/Warning/Info hierarchy + đồng bộ màu Chart.js từ CSS tokens | ⬜ Chưa làm | — |
| **GĐ 7** | Kiểm thử toàn diện `320px–1440px+` (6 trang User + 5 trang Admin + 5 Modal + offline font) & Merge `ui-redesign` → `main` | ⬜ Chưa làm | — |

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
