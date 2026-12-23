# 01. TỔNG QUAN HỆ THỐNG (SYSTEM ARCHITECTURE & MAP)

## 1. Kiến trúc tổng thể

Dự án **Quản lý thu chi cá nhân (`quanly_thuchi`)** là ứng dụng web quản lý tài chính cá nhân đa người dùng kết hợp Machine Learning và OCR đối soát hóa đơn, xây dựng theo kiến trúc **3 tầng (3-tier) nhẹ** không dùng framework nặng:

```mermaid
flowchart LR
  subgraph Frontend["Frontend (SPA nhẹ)"]
    HTML["index.html (Bootstrap 5)"]
    JS["assets/js/dashboard.js (Vanilla JS + Chart.js)"]
    CSS["assets/css/style.css"]
  end

  subgraph Backend["Backend REST/JSON API (PHP 8.3)"]
    BOOT["api/bootstrap.php (Session, CSRF, RBAC, Helpers)"]
    AUTH["api/auth.php"]
    ADMIN["api/admin.php"]
    FIN["api/transactions.php, dashboard_stats.php, resources.php, transfer.php"]
    MLAPI["api/forecast.php, anomaly.php, simulation.php"]
    IO["api/import_csv.php, import_json.php, export.php, upload_invoice.php"]
  end

  subgraph Python["Python CLI Workers (UTF-8 JSON via stdin/stdout)"]
    FML["python/finance_ml.py (Naive Bayes, OLS, MAD, Evaluate)"]
    CSV["python/clean_csv.py"]
    OCR["python/ocr_reconcile.py (Tesseract + PyMuPDF)"]
  end

  subgraph Data["Dữ liệu & Lưu trữ"]
    DB[("MySQL / InnoDB (16 bảng 3NF)")]
    UP["uploads/csv, uploads/invoices (.htaccess chặn truy cập trực tiếp)"]
  end

  HTML --> JS
  JS -->|Fetch JSON + Cookie + X-CSRF-Token| Backend
  Backend --> BOOT
  BOOT --> DB
  Backend --> Python
  IO --> UP
```

## 2. Công nghệ đang sử dụng

| Tầng | Công nghệ | Phiên bản / Ghi chú |
|---|---|---|
| Frontend | HTML5, CSS3, Vanilla JS, Bootstrap 5.3.3 (CDN), Chart.js 4.4.4 (CDN) | Không cần build bundler, tách 2 không gian giao diện Admin / User |
| Backend | PHP (strict_types), PDO MySQL (`ATTR_EMULATE_PREPARES => false`) | Kiểm thử trên PHP 8.3.38 CLI/Server |
| Database | MySQL / InnoDB (`utf8mb4_unicode_ci`) | Thiết kế chuẩn 3NF trong `database/schema.sql` (16 bảng) |
| ML & Data | Python 3.12 (thuần standard library cho `finance_ml.py` và `clean_csv.py`) | Không phụ thuộc scikit-learn; `ocr_reconcile.py` dùng `Pillow`, `PyMuPDF`, `pytesseract` + `tesseract` |
| Xác thực & Bảo mật | PHP Session (`HttpOnly`, `SameSite=Lax`), `password_hash/verify`, CSRF Token (`X-CSRF-Token`), RBAC Permission Map | Chống Brute-force login, Security headers (`nosniff`, `DENY`, `no-store`) |

## 3. Cấu trúc thư mục hiện tại

```text
quanly_thuchi/
├── index.html                        # Giao diện chính (Auth + User Workspace + Admin Console)
├── DATABASE_DESIGN.md                # Tài liệu thiết kế DB gốc
├── PROJECT_STATE.md                  # Ghi chú lịch sử trạng thái dự án
├── tk                                # File ghi chú tài khoản demo (cần lưu ý bảo mật khi deploy)
├── assets/
│   ├── css/style.css                 # Giao diện, thẻ KPI, biểu đồ, bảng, print CSS
│   └── js/dashboard.js               # Toàn bộ logic Frontend (Auth, User tabs, Admin console, CSRF)
├── config/
│   └── db.php                        # Kết nối PDO MySQL qua biến môi trường DB_HOST/PORT/NAME/USER/PASS
├── api/
│   ├── bootstrap.php                 # Session, Security headers, CSRF, RBAC, Audit/Error log, Python bridge
│   ├── auth.php                      # Login, Register, Logout, Me, Update Profile, Change Password
│   ├── admin.php                     # Dashboard ẩn danh, Users, System Categories, Labels, ML Evaluate, Logs
│   ├── dashboard_stats.php           # KPI, tổng số dư ví, trend 6 tháng, cơ cấu chi, ngân sách, daily, ML
│   ├── transactions.php              # CRUD giao dịch (kèm ví), tìm kiếm/lọc, đối soát hóa đơn
│   ├── resources.php                 # CRUD Ví (kèm số dư thực tế), Danh mục cá nhân, Tag, Định kỳ, Ngân sách, Mục tiêu
│   ├── transfer.php                  # Chuyển tiền nội bộ giữa 2 ví
│   ├── forecast.php                  # Dự báo 3 lớp (Fixed / Variable / Seasonal) + lưu expense_forecasts
│   ├── simulation.php                # Mô phỏng kịch bản giảm chi (What-if)
│   ├── anomaly.php                   # Danh sách cảnh báo bất thường + phản hồi Đúng/Sai
│   ├── import_csv.php                # Nhập CSV qua clean_csv.py + batch ML + chống trùng fingerprint
│   ├── import_json.php               # Nhập JSON + batch ML + chống trùng fingerprint
│   ├── export.php                    # Xuất CSV (UTF-8 BOM, chống Formula Injection) / JSON theo kỳ
│   └── upload_invoice.php            # Upload ảnh/PDF + OCR + đối soát tự động theo điểm tương đồng
├── database/
│   ├── schema.sql                    # Schema chính thức 16 bảng (3NF, InnoDB)
│   ├── seed.php                      # Dữ liệu mẫu idempotent (2 admin, 5 user, 12 tháng lịch sử)
│   ├── quanly_thuchi.sql             # File schema cũ (legacy, không đồng bộ với code hiện tại)
│   └── migrations/001_ml_metadata.sql # Migration cũ (đã tích hợp vào schema.sql)
├── python/
│   ├── finance_ml.py                 # Naive Bayes, OLS Forecast, MAD Anomaly, Evaluate (CV/Backtest)
│   ├── clean_csv.py                  # Chuẩn hóa ngày, loại, số tiền VNĐ, loại trùng trong file CSV
│   ├── ocr_reconcile.py              # Trích xuất vendor/ngày/tổng tiền hóa đơn bằng Tesseract + PyMuPDF
│   ├── requirements.txt              # Pillow, PyMuPDF, pytesseract
│   ├── test_finance_ml.py            # 6 unit test cho ML
│   └── test_clean_csv.py             # 4 unit test cho CSV cleaner
├── uploads/
│   ├── .htaccess                     # Chặn truy cập trực tiếp qua Apache
│   ├── csv/                          # Thư mục tạm xử lý CSV (xóa file ngay sau khi xử lý)
│   └── invoices/                     # Lưu trữ ảnh/PDF hóa đơn đã tải lên
└── docs/audit/                       # Bộ 8 tài liệu kiểm toán toàn diện
```

## 4. Luồng hoạt động chính

### 4.1. Luồng xác thực & phân quyền
1. Trình duyệt mở `index.html`, gọi `GET api/auth.php?action=me`.
2. Nếu chưa đăng nhập (`401`), hiển thị form Đăng nhập / Đăng ký.
3. Khi đăng nhập thành công (`POST api/auth.php?action=login`):
   - Kiểm tra chống brute-force (tối đa 10 lần sai / 15 phút theo email hoặc IP).
   - Xác thực `password_verify()` và trạng thái `is_active = TRUE`.
   - Gọi `session_regenerate_id(true)`, sinh mới `csrf_token`, trả về `user`, `permissions`, `csrf_token`.
4. Mọi request thay đổi dữ liệu (`POST`/`PUT`/`PATCH`/`DELETE`) sau khi đăng nhập đều phải gửi header `X-CSRF-Token`.
5. Backend kiểm tra quyền tại mọi endpoint bằng `require_permission(...)` (xác thực lại `is_active` và `role` từ DB mỗi request).
6. Frontend phân tách hoàn toàn **User Workspace** (`role = 'user'`) và **Admin Console** (`role = 'admin'`).

### 4.2. Luồng xử lý dữ liệu & Machine Learning
- **Nhập giao dịch (thủ công / CSV / JSON)**: Nếu người dùng để trống danh mục, PHP gọi `finance_ml.py` (`classify` hoặc `classify_batch`) với lịch sử giao dịch của người dùng **kết hợp** nhãn chuẩn trong `training_labels`. Kết quả lưu kèm `category_confidence`, `category_source`, `category_explanation`.
- **Thống kê & Bất thường (`dashboard_stats.php`)**: Truy vấn KPI (`Thu`, `Chi`, `Transfer` tách biệt), tổng số dư ví, chuỗi 6 tháng, cơ cấu danh mục (`LEFT JOIN` không bỏ sót giao dịch chưa phân loại), tiến độ ngân sách, dòng tiền theo ngày. Đồng thời truyền 6 tháng lịch sử chi tiêu làm baseline vào `finance_ml.py analyze` (kèm `target_month`) để phát hiện ngoại lai bằng Modified Z-score (MAD) và lưu vào `anomaly_alerts`.
- **Dự báo 3 lớp (`forecast.php`)**: Kết hợp khoản định kỳ (`recurring_rules`), trung bình/độ lệch chuẩn 6 tháng biến đổi và chênh lệch mùa vụ cùng kỳ năm trước (đã trừ khoản cố định), lưu vào `expense_forecasts` và hiển thị rõ giới hạn dữ liệu.
- **Đánh giá mô hình (`admin.php?action=retrain`)**: Thực thi `finance_ml.py evaluate` trên dữ liệu thực tế ẩn danh (5-fold CV cho phân loại, rolling backtest cho dự báo, feedback precision cho bất thường) rồi ghi phiên bản và chỉ số thật vào `ml_models`.

## 5. Bảng ánh xạ API & Trạng thái hoạt động thực tế

| Endpoint | Quyền yêu cầu | Trạng thái hoạt động sau hoàn thiện |
|---|---|---|
| `GET/POST api/auth.php` | Public (`login/register`) / Authenticated (`me/logout/profile/password`) | **Hoạt động thực tế đầy đủ** (đã kiểm thử E2E) |
| `GET/POST/DELETE api/transactions.php` | `finance.transactions` (`user`) | **Hoạt động thực tế đầy đủ** (kèm ví, lọc Transfer, sửa qua modal, đối soát) |
| `GET/POST/DELETE api/resources.php` | `finance.resources`, `finance.categories` (`user`) | **Hoạt động thực tế đầy đủ** (6 tài nguyên, tính số dư ví thời gian thực) |
| `POST api/transfer.php` | `finance.transfer` (`user`) | **Hoạt động thực tế đầy đủ** (cập nhật 2 ví, không làm lệch KPI Thu/Chi) |
| `GET api/dashboard_stats.php` | `finance.dashboard` (`user`) | **Hoạt động thực tế đầy đủ** (biểu đồ + baseline 6 tháng cho ML) |
| `GET api/forecast.php` | `finance.forecast` (`user`) | **Hoạt động thực tế đầy đủ** (3 lớp, đồng bộ KPI, có cảnh báo giới hạn) |
| `POST api/simulation.php` | `finance.simulation` (`user`) | **Hoạt động thực tế đầy đủ** (hỗ trợ `this_month` / `next_month`) |
| `GET/POST api/anomaly.php` | `finance.anomaly` (`user`) | **Hoạt động thực tế đầy đủ** (phản hồi `false_positive` ẩn khỏi banner) |
| `POST api/import_csv.php` | `finance.import_export` (`user`) | **Hoạt động thực tế đầy đủ** (batch ML + chống trùng DB + ghi log) |
| `POST api/import_json.php` | `finance.import_export` (`user`) | **Hoạt động thực tế đầy đủ** (batch ML + chống trùng DB + ghi log) |
| `GET api/export.php` | `finance.import_export` (`user`) | **Hoạt động thực tế đầy đủ** (CSV có UTF-8 BOM & chống Formula Injection, JSON) |
| `POST api/upload_invoice.php` | `finance.invoices` (`user`) | **Hoạt động một phần phụ thuộc môi trường** (API & logic đối soát hoàn chỉnh; OCR cần cài thêm `tesseract`, `PyMuPDF`, `pytesseract`) |
| `GET/POST api/admin.php` | `admin.*` (`admin`) | **Hoạt động thực tế đầy đủ** (tách quyền Least Privilege, ML evaluate thật, đã vô hiệu hóa `clean` nguy hiểm) |
