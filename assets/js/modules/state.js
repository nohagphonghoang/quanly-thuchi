export const formatVnd = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;

export const formatCompactVnd = (value) => {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1).replace(/\.0$/, '')}tỷ`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}tr`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)}k`;
  return `${sign}${abs}đ`;
};

export function parseRgbChannels(colorStr) {
  const match = String(colorStr || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function hexToRgba(hex, alpha = 1) {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

export function localMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function initialsOf(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0].slice(0, 2).toUpperCase();
}

export function currentTimeLabel() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

export function classifyInsightSeverity(text) {
  const s = String(text || '');
  if (s.includes('Cảnh báo đỏ') || s.includes('vượt ngân sách')) return 'danger';
  if (s.includes('Cảnh báo') || s.includes('Lưu ý')) return 'warning';
  return 'info';
}

export function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseJsonSafe(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export const ALERT_META = {
  danger: { icon: 'bi-exclamation-octagon-fill', title: 'Lỗi nghiêm trọng' },
  warning: { icon: 'bi-exclamation-triangle-fill', title: 'Cảnh báo' },
  info: { icon: 'bi-info-circle-fill', title: 'Thông tin' },
  success: { icon: 'bi-check-circle-fill', title: 'Thành công' },
};

export const SECTION_META = {
  userOverview: { title: 'Tổng quan tài chính', subtitle: 'Chỉ số KPI, dòng tiền 6 tháng và phân tích thông minh' },
  userTransactions: { title: 'Sổ giao dịch', subtitle: 'Ghi nhận, tìm kiếm, lọc và chỉnh sửa giao dịch cá nhân' },
  userInvoices: { title: 'Đối soát hóa đơn', subtitle: 'Tải ảnh hoặc PDF hóa đơn để tự đọc và khớp với giao dịch chi' },
  userWallets: { title: 'Ví & Chuyển tiền nội bộ', subtitle: 'Theo dõi số dư thực tế từng ví và chuyển tiền giữa các ví' },
  userPlanning: { title: 'Ngân sách & Kế hoạch', subtitle: 'Hạn mức tháng, khoản định kỳ, mục tiêu tiết kiệm, danh mục và thẻ' },
  userForecastMl: { title: 'Dự báo chi tiêu', subtitle: 'Ước tính chi tiêu sắp tới, thử tính giảm chi và xem cảnh báo chi cao' },
  adminOverview: { title: 'Tổng quan hệ thống', subtitle: 'Giám sát vận hành và thống kê tổng hợp ẩn danh' },
  adminUsers: { title: 'Tài khoản & Vai trò', subtitle: 'Tạo, khóa/mở khóa và phân quyền người dùng' },
  adminCategories: { title: 'Danh mục chuẩn hệ thống', subtitle: 'Quản lý danh mục thu chi dùng chung' },
  adminMl: { title: 'Mô hình ML & Nhãn chuẩn', subtitle: 'Đánh giá thực tế bằng kiểm thử chéo / backtest và quản lý nhãn chuẩn' },
  adminLogs: { title: 'Nhật ký kiểm toán & Lỗi', subtitle: 'Theo dõi lịch sử thao tác và sự cố nhập liệu / hệ thống' },
};

export const USER_SECTION_LOADERS = {
  userOverview: ['dashboard', 'forecast'],
  userTransactions: ['transactions', 'wallets', 'categories', 'tags'],
  userInvoices: ['transactions'],
  userWallets: ['wallets'],
  userPlanning: ['categories', 'budgets', 'recurring', 'goals', 'tags'],
  userForecastMl: ['forecast', 'anomalies', 'categories', 'dashboard'],
};

export const ADMIN_SECTION_LOADERS = {
  adminOverview: ['adminSummary'],
  adminUsers: ['adminUsers'],
  adminCategories: ['adminCategories'],
  adminMl: ['adminLabels', 'adminCategories'],
  adminLogs: ['adminLogs'],
};

export const MONTH_SCOPED_LOADERS = ['dashboard', 'forecast', 'transactions'];

export const METRIC_LABELS = {
  algorithm: 'Thuật toán',
  status: 'Trạng thái',
  folds: 'Số fold CV',
  raw_sample_count: 'Tổng mẫu thô',
  sample_count: 'Mẫu duy nhất',
  class_count: 'Số danh mục',
  accuracy: 'Độ chính xác',
  balanced_accuracy: 'Balanced Acc',
  macro_f1: 'Macro F1',
  weighted_f1: 'Weighted F1',
  minority_f1: 'F1 lớp thiểu số',
  majority_baseline_accuracy: 'Baseline đa số',
  imbalance_ratio: 'Tỷ lệ lệch lớp',
  imbalance_level: 'Mức lệch lớp',
  f1: 'F1',
  series_count: 'Số chuỗi lịch sử',
  evaluations: 'Số điểm backtest',
  mae: 'MAE',
  rmse: 'RMSE',
  mape: 'MAPE',
  naive_mae: 'MAE Baseline',
  beats_naive: 'Tốt hơn baseline',
  confirmed: 'Báo đúng',
  false_positive: 'Báo sai',
  pending: 'Chờ phản hồi',
  evaluated_count: 'Đã đánh giá',
  feedback_coverage: 'Độ phủ phản hồi',
  precision: 'Độ chuẩn (Precision)',
};

export const METRIC_STATUS_LABELS = {
  evaluated: 'Đã đánh giá',
  insufficient_data: 'Thiếu dữ liệu',
  insufficient_feedback: 'Thiếu phản hồi',
};

export const IMBALANCE_LEVEL_LABELS = {
  balanced: 'Cân bằng',
  moderate: 'Lệch vừa',
  severe: 'Lệch mạnh',
};

export function formatMetricValue(key, val) {
  if (key === 'status' && METRIC_STATUS_LABELS[val]) return METRIC_STATUS_LABELS[val];
  if (key === 'imbalance_level' && IMBALANCE_LEVEL_LABELS[val]) return IMBALANCE_LEVEL_LABELS[val];
  if (key === 'imbalance_ratio' && typeof val === 'number') return `${val}:1`;
  if (typeof val === 'boolean') return val ? 'Có' : 'Không';
  if ([
    'accuracy',
    'balanced_accuracy',
    'macro_f1',
    'weighted_f1',
    'minority_f1',
    'majority_baseline_accuracy',
    'f1',
    'precision',
    'mape',
    'feedback_coverage',
  ].includes(key) && typeof val === 'number') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (['mae', 'rmse', 'naive_mae'].includes(key) && typeof val === 'number' && val >= 100) {
    return formatVnd(val);
  }
  return String(val);
}

export function formatMetricsSummary(raw) {
  const obj = parseJsonSafe(raw);
  if (!obj || Array.isArray(obj)) return String(raw || '—');
  const priorityKeys = [
    'status',
    'accuracy',
    'balanced_accuracy',
    'macro_f1',
    'imbalance_ratio',
    'f1',
    'precision',
    'mae',
    'naive_mae',
    'rmse',
    'mape',
    'sample_count',
    'evaluations',
    'evaluated_count',
  ];
  const parts = [];
  priorityKeys.forEach((key) => {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      parts.push(`${METRIC_LABELS[key] || key}: ${formatMetricValue(key, obj[key])}`);
    }
  });
  if (!parts.length) {
    Object.entries(obj).forEach(([key, val]) => {
      if (key === 'limitation' || val === null || val === '' || typeof val === 'object') return;
      parts.push(`${METRIC_LABELS[key] || key}: ${formatMetricValue(key, val)}`);
    });
  }
  return parts.length ? parts.join(' • ') : '—';
}

export function formatAuditDetails(raw) {
  const obj = parseJsonSafe(raw);
  if (!obj || Array.isArray(obj)) return raw ? String(raw) : '—';
  const entries = Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!entries.length) return '—';
  const labels = {
    role: 'Vai trò',
    is_active: 'Hoạt động',
    type: 'Loại',
    amount: 'Số tiền',
    format: 'Định dạng',
    month: 'Tháng',
    count: 'Số dòng',
    imported: 'Đã nhập',
    skipped: 'Bỏ qua',
    skipped_duplicates: 'Trùng lặp',
    status: 'Trạng thái',
    model_type: 'Mô hình',
    version: 'Phiên bản',
    feedback: 'Phản hồi',
    reason: 'Lý do',
    name: 'Tên',
    category_type: 'Loại',
    from: 'Từ ví #',
    to: 'Sang ví #',
    transaction_id: 'GD #',
    matched_tx_id: 'Khớp GD #',
    similarity_score: 'Điểm khớp',
    email: 'Email',
    processed_rules: 'Khoản định kỳ xử lý',
    created_count: 'GD đã tạo',
    as_of_date: 'Tính đến ngày',
    date_from: 'Từ ngày',
    date_to: 'Đến ngày',
  };
  return entries.map(([k, v]) => {
    const label = labels[k] || k;
    if (k === 'amount' && Number.isFinite(Number(v))) return `${label}: ${formatVnd(v)}`;
    if (typeof v === 'boolean') return `${label}: ${v ? 'Có' : 'Không'}`;
    return `${label}: ${v}`;
  }).join(' • ');
}

export const appState = {
  user: null,
  permissions: [],
  csrfToken: '',
  wallets: [],
  categories: [],
  tags: [],
  activeSection: '',
  lastDashboardData: null,
  chartsDirty: false,
  lastChartCompact: typeof window !== 'undefined' ? window.innerWidth <= 480 : false,
  editingResource: null,
  loadedLoaders: new Set(),
  staleLoaders: new Set(),
  pagination: {
    txPage: 1,
    txPerPage: 25,
    invoicePage: 1,
    invoicePerPage: 20,
    adminAuditPage: 1,
    adminErrorPage: 1,
    adminLogPerPage: 25,
  },
  notifications: {
    alerts: [],
    limitations: [],
    history: [],
    lastInsightSig: '',
    lastLimitationSig: '',
  },
};

export function resetPaginationState() {
  appState.pagination.txPage = 1;
  appState.pagination.invoicePage = 1;
  appState.pagination.adminAuditPage = 1;
  appState.pagination.adminErrorPage = 1;
}

export function resetSyncFlags() {
  appState.loadedLoaders.clear();
  appState.staleLoaders.clear();
}

export function markLoadersStale(keys = []) {
  keys.forEach((key) => {
    if (key) appState.staleLoaders.add(key);
  });
}

export function markLoaderFresh(key) {
  appState.loadedLoaders.add(key);
  appState.staleLoaders.delete(key);
}

export function getNeededLoadersForSection(sectionKey) {
  const required = USER_SECTION_LOADERS[sectionKey] || ADMIN_SECTION_LOADERS[sectionKey] || [];
  return required.filter((key) => !appState.loadedLoaders.has(key) || appState.staleLoaders.has(key));
}
