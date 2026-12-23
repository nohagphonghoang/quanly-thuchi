# 05. ĐÁNH GIÁ MACHINE LEARNING & PHÂN TÍCH DỮ LIỆU

## 1. Kết luận tổng quan: ML có thật hay minh họa?

Hệ thống có **3 bài toán ML/thống kê hoạt động thật** trong [python/finance_ml.py](file:///d:/Kì%201%20năm%204/quanly_thuchi/python/finance_ml.py) và [api/forecast.php](file:///d:/Kì%201%20năm%204/quanly_thuchi/api/forecast.php), **KHÔNG phải chỉ có giao diện minh họa**.
Tuy nhiên, trước kiểm toán tồn tại **1 điểm giả mạo số liệu nghiêm trọng**: chức năng `retrain` trong `api/admin.php` từng **hardcode cố định** chỉ số đánh giá (`f1=0.82`, `mae=0.12`, `rmse=0.16`, `f1=0.78`) mà không thực sự chạy đánh giá trên dữ liệu. Điểm này **đã được sửa triệt để** bằng chế độ `evaluate` thực tế trong `python/finance_ml.py`.

---

## 2. Đánh giá chi tiết từng mô hình

### 2.1. Mô hình 1: Phân loại danh mục tự động (`classify_category` / `classify_batch`)

- **Thuật toán:** Multinomial Naive Bayes với Laplace smoothing ($\alpha = 1$), tính log-posterior + softmax chuẩn hóa xác suất, ngưỡng tin cậy tối thiểu `0.35` (dưới ngưỡng sẽ gán `Khác` với `confidence = 0`).
- **Tiền xử lý:** Tokenize Unicode (`[^\W_]+`), `casefold()`, loại bỏ stop words tiếng Việt/Anh và token độ dài 1 ký tự. *(Đã sửa lỗi stop words chứa dấu `_` như `tai_khoan`, `thanh_toan` trước đây không bao giờ khớp.)*
- **Dữ liệu đầu vào (Đã cải thiện):**
  - Trước sửa: Chỉ đọc lịch sử giao dịch cũ của riêng user -> người dùng mới (cold-start) luôn rơi về `Khác`.
  - Sau sửa (`fetch_classification_history` trong `api/bootstrap.php`): Kết hợp lịch sử giao dịch của user (tối đa 400 dòng gần nhất) **với** các nhãn chuẩn đang hoạt động trong `training_labels` (`user_id IS NULL OR user_id = ?`). Đã kiểm thử E2E: user mới tạo 0 giao dịch vẫn phân loại đúng `"Ăn trưa quán cơm phở"` -> `"Ăn uống"` (`source = ML`).
- **Tối ưu hiệu năng:** Bổ sung `classify_batch` giúp `import_csv.php` và `import_json.php` chỉ gọi 1 tiến trình Python cho mỗi loại `Thu`/`Chi` thay vì gọi N tiến trình cho N dòng.
- **Đánh giá thực tế (5-fold Cross-Validation trên dữ liệu kiểm thử):**
  - Chạy qua `POST api/admin.php` (`action=retrain`, `model_type=category`):
  - `sample_count = 1023`, `class_count = 12`, `folds = 5`, **`accuracy = 0.9941`**, **`macro_f1 = 0.8217`**.
- **Giới hạn:**
  - Chưa xử lý bỏ dấu tiếng Việt (ví dụ `"an trua"` và `"ăn trưa"` là 2 token khác nhau) và chưa dùng n-gram 2 từ (`"tiền nhà"`, `"gửi xe"`).
  - Nếu tổng số mẫu $< 6$ hoặc $< 2$ lớp, hệ thống trả trạng thái `insufficient_data` kèm thông báo rõ ràng thay vì in chỉ số giả.

### 2.2. Mô hình 2: Dự báo chi tiêu (3 lớp trong `api/forecast.php` + OLS trong `finance_ml.py`)

- **Thuật toán:**
  1. **Mô hình chính — Dự báo 3 lớp (`api/forecast.php`):**
     - *Lớp cố định (`fixed`):* Sinh lịch phát sinh thực tế từ `recurring_rules` trong khoảng ngày còn lại của tháng này và cả tháng tới (khoảng $\pm 5\%$, độ tin cậy `0.95`).
     - *Lớp biến đổi (`variable`):* Tính trung bình ($\mu$) và độ lệch chuẩn ($\sigma$) 6 tháng gần nhất theo từng danh mục, trừ đi phần cố định cùng danh mục để tránh trùng; tháng này nhân theo tỷ lệ ngày còn lại (`remainingDays / daysInMonth`).
     - *Lớp mùa vụ (`seasonal`):* Khi có dữ liệu cùng kỳ năm trước và $\ge 6$ tháng lịch sử, lấy phần vượt của cùng kỳ năm trước (sau khi đã trừ chi cố định) so với mức biến đổi trung bình (độ tin cậy `0.45`).
  2. **Mô hình tham chiếu — Hồi quy tuyến tính OLS (`linear_forecast` trong `finance_ml.py`):**
     - Hồi quy tuyến tính đơn biến trên chuỗi tổng chi các **tháng đã hoàn chỉnh** gần nhất (đã sửa lỗi trước đây đưa tháng hiện tại chưa kết thúc vào làm kéo tụt xu hướng).
- **Lỗi đã phát hiện & sửa:**
  - Sửa lỗi dùng `date('d')` cho tháng quá khứ/tương lai (tháng quá khứ nay trả `remaining_expected = 0`).
  - Sửa lỗi cộng trùng chi cố định trong lớp mùa vụ.
  - Sửa lỗi hiển thị 2 con số dự báo khác nhau trên cùng trang (nay KPI và bảng dự báo đồng bộ từ mô hình 3 lớp; OLS hiển thị riêng làm tham chiếu).
  - Bổ sung trường `data_months`, `data_sufficient` và `limitations` thông báo trung thực khi dữ liệu $< 3$ tháng hoặc $< 12$ tháng.
- **Đánh giá thực tế (Rolling one-step-ahead Backtest trên dữ liệu seed 12 tháng của 5 user):**
  - Chạy qua `POST api/admin.php` (`action=retrain`, `model_type=forecast`):
  - `series_count = 5`, `evaluations = 40`, **`MAE = 5,534,750.83 đ`**, **`RMSE = 6,537,767.76 đ`**, **`MAPE = 22.81%`**.
  - *Nhận xét trung thực:* Sai số MAPE 22.81% phản ánh đúng thực tế vì dữ liệu mẫu có khoản đột biến 9.000.000 đ lặp mỗi 4 tháng mà hồi quy tuyến tính đơn biến không dự đoán được đột biến; do đó dùng mô hình 3 lớp làm dự báo chính là hợp lý hơn.

### 2.3. Mô hình 3: Phát hiện chi tiêu bất thường (`detect_anomalies`)

- **Thuật toán:** Modified Z-score theo từng danh mục dùng Trung vị (`median`) và Độ lệch tuyệt đối trung vị (`MAD`):
  $$\text{scale} = \max(1.4826 \times \text{MAD},\; 0.1 \times \text{median},\; 1.0), \quad z = \frac{|x - \text{median}|}{\text{scale}}$$
  Cảnh báo khi $z \ge 3.5$ và $x > 1.5 \times \text{median}$, yêu cầu tối thiểu 4 giao dịch trong danh mục làm baseline.
- **Cải tiến đã thực hiện:**
  - `dashboard_stats.php` hiện truyền **6 tháng lịch sử** làm baseline và lọc chỉ phát cảnh báo cho `target_month` (trước đây chỉ truyền 1 tháng nên bỏ sót bất thường ở danh mục ít giao dịch).
  - Lưu đúng giá trị `score` thống kê thật vào `anomaly_alerts.score` (thay vì `confidence * 5`).
  - Khi user đánh dấu `"Sai"` (`false_positive`), cảnh báo đó không còn lặp lại trên banner `insights` của Dashboard.
- **Đánh giá thực tế (Feedback Precision):**
  - Chạy qua `POST api/admin.php` (`action=retrain`, `model_type=anomaly`):
  - Tính `precision = confirmed / (confirmed + false_positive)` trực tiếp từ phản hồi người dùng trong `anomaly_alerts`, kèm thông báo rõ giới hạn không đo được Recall khi thiếu nhãn cho giao dịch bình thường.

## 3. Cách lưu trữ & kết nối mô hình

- Hiện tại mô hình phân loại và phát hiện bất thường là thuật toán nhẹ **tính trực tiếp theo ngữ cảnh dữ liệu thời gian thực** (stateless Python CLI), không cần lưu file `.pkl` nặng trên đĩa.
- Bảng `ml_models` lưu **phiên bản, siêu tham số (`parameters`), chỉ số đánh giá thật (`metrics`), trạng thái (`active`/`inactive`) và `trained_at`** để liên kết truy vết với `expense_forecasts.model_id` và `anomaly_alerts.model_id`.
- Với quy mô đồ án / ứng dụng tài chính cá nhân vài nghìn đến vài chục nghìn giao dịch, cách tiếp cận này đơn giản, minh bạch, dễ bảo trì và không phát sinh nợ hạ tầng ML nặng.
