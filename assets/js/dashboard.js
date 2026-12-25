const formatVnd = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;
const formatCompactVnd = (value) => {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1).replace(/\.0$/, '')}tỷ`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}tr`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)}k`;
  return `${sign}${abs}đ`;
};
const chartInstances = {};

function readCssToken(name, fallback = '') {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function parseRgbChannels(colorStr) {
  const match = String(colorStr || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hexToRgba(hex, alpha = 1) {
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

function getChartTheme(referenceEl = null) {
  const card = referenceEl ? referenceEl.closest('.surface-card') : document.querySelector('#sec-userOverview .surface-card');
  const computedBg = card ? getComputedStyle(card).backgroundColor : readCssToken('--chart-surface', '#ffffff');
  const rgb = parseRgbChannels(computedBg);
  const isDarkSurface = rgb ? ((0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) < 128) : false;

  return {
    isDarkSurface,
    income: readCssToken('--chart-income', '#10b981'),
    incomeFill: readCssToken('--chart-income-fill', 'rgba(16, 185, 129, 0.22)'),
    expense: readCssToken('--chart-expense', '#ef4444'),
    expenseFill: readCssToken('--chart-expense-fill', 'rgba(239, 68, 68, 0.22)'),
    balance: readCssToken('--chart-balance', '#3b82f6'),
    warning: readCssToken('--chart-warning', '#f59e0b'),
    grid: isDarkSurface ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.08)',
    axis: isDarkSurface ? '#cbd5e1' : readCssToken('--chart-axis', '#64748b'),
    surface: rgb ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})` : readCssToken('--chart-surface', '#ffffff'),
    tooltipBg: isDarkSurface ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.92)',
    font: readCssToken('--font-ui', 'Inter, Arial, sans-serif'),
    palette: [
      readCssToken('--chart-cat-1', '#3b82f6'),
      readCssToken('--chart-cat-2', '#f59e0b'),
      readCssToken('--chart-cat-3', '#10b981'),
      readCssToken('--chart-cat-4', '#ef4444'),
      readCssToken('--chart-cat-5', '#8b5cf6'),
      readCssToken('--chart-cat-6', '#06b6d4'),
      readCssToken('--chart-cat-7', '#ec4899'),
      readCssToken('--chart-cat-8', '#84cc16'),
      readCssToken('--chart-cat-9', '#6366f1'),
      readCssToken('--chart-cat-10', '#94a3b8'),
    ],
  };
}

const appState = {
  user: null,
  permissions: [],
  csrfToken: '',
  wallets: [],
  categories: [],
  tags: [],
  activeSection: '',
  lastDashboardData: null,
  chartsDirty: false,
  lastChartCompact: window.innerWidth <= 480,
  editingResource: null,
  notifications: {
    alerts: [],
    limitations: [],
    history: [],
    lastInsightSig: '',
    lastLimitationSig: '',
  },
};

const SECTION_META = {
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

function localMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function initialsOf(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : parts[0].slice(0, 2).toUpperCase();
}

const ALERT_META = {
  danger: { icon: 'bi-exclamation-octagon-fill', title: 'Lỗi nghiêm trọng' },
  warning: { icon: 'bi-exclamation-triangle-fill', title: 'Cảnh báo' },
  info: { icon: 'bi-info-circle-fill', title: 'Thông tin' },
  success: { icon: 'bi-check-circle-fill', title: 'Thành công' },
};

function renderStructuredAlert(box, message = '', type = 'info', dismissible = false) {
  if (!box) return;
  const variant = ALERT_META[type] ? type : 'info';
  box.replaceChildren();
  if (!message) {
    box.className = `alert app-alert app-alert-${variant} d-none mb-3`;
    return;
  }
  box.className = `alert app-alert app-alert-${variant} mb-3`;
  const icon = document.createElement('i');
  icon.className = `bi ${ALERT_META[variant].icon} app-alert-icon`;
  icon.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'app-alert-body';
  const titleEl = document.createElement('span');
  titleEl.className = 'app-alert-title';
  titleEl.textContent = ALERT_META[variant].title;
  const textEl = document.createElement('span');
  textEl.textContent = message;
  body.append(titleEl, textEl);
  box.append(icon, body);

  if (dismissible) {
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'app-alert-close';
    closeBtn.setAttribute('aria-label', 'Đóng thông báo');
    closeBtn.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
    closeBtn.addEventListener('click', () => renderStructuredAlert(box, '', variant, false));
    box.append(closeBtn);
  }
}

const TOAST_DEFAULT_DURATION_MS = 5500;

function syncTopbarHeightVar() {
  const topbar = document.querySelector('.app-topbar');
  if (!topbar) return;
  const h = Math.round(topbar.getBoundingClientRect().height);
  if (h > 0) {
    document.documentElement.style.setProperty('--topbar-h', `${h}px`);
  }
}

function currentTimeLabel() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

function classifyInsightSeverity(text) {
  const s = String(text || '');
  if (s.includes('Cảnh báo đỏ') || s.includes('vượt ngân sách')) return 'danger';
  if (s.includes('Cảnh báo') || s.includes('Lưu ý')) return 'warning';
  return 'info';
}

function renderAlertsCenter() {
  const badge = document.getElementById('alertsBellBadge');
  const body = document.getElementById('alertsPanelBody');
  const clearBtn = document.getElementById('clearAlertHistoryBtn');
  if (!body || !badge) return;

  const { alerts, limitations, history } = appState.notifications;
  const activeItems = [
    ...alerts.map((text) => ({ text, variant: classifyInsightSeverity(text) })),
    ...limitations.map((text) => ({ text: `Lưu ý dự báo: ${text}`, variant: 'warning' })),
  ];

  const badgeCount = activeItems.length;
  badge.classList.remove('has-info-only', 'has-warning');
  if (badgeCount > 0) {
    badge.textContent = badgeCount > 9 ? '9+' : String(badgeCount);
    badge.hidden = false;
    const hasDanger = activeItems.some((item) => item.variant === 'danger');
    const hasWarning = activeItems.some((item) => item.variant === 'warning');
    if (!hasDanger && hasWarning) badge.classList.add('has-warning');
    else if (!hasDanger && !hasWarning) badge.classList.add('has-info-only');
  } else {
    badge.hidden = true;
  }

  if (clearBtn) {
    clearBtn.hidden = history.length === 0;
  }

  body.replaceChildren();
  if (!activeItems.length && !history.length) {
    body.append(createEmptyStateNode('bi-bell-slash', 'Chưa có cảnh báo hay thông báo', 'Cảnh báo ngân sách, bất thường và lịch sử thao tác sẽ hiện ở đây.', true));
    return;
  }

  if (activeItems.length) {
    const group = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'alerts-group-title';
    title.textContent = `Cảnh báo & lưu ý kỳ hiện tại (${activeItems.length})`;
    group.append(title);

    const list = document.createElement('div');
    list.className = 'd-flex flex-column gap-2';
    activeItems.forEach(({ text, variant }) => {
      const row = document.createElement('div');
      row.className = `alerts-item alerts-item-${variant}`;
      const icon = document.createElement('i');
      icon.className = `bi ${ALERT_META[variant].icon} app-toast-icon`;
      icon.setAttribute('aria-hidden', 'true');
      const txt = document.createElement('div');
      txt.textContent = text;
      row.append(icon, txt);
      list.append(row);
    });
    group.append(list);
    body.append(group);
  }

  if (history.length) {
    const group = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'alerts-group-title';
    title.textContent = `Thông báo gần đây (${history.length})`;
    group.append(title);

    const list = document.createElement('div');
    list.className = 'd-flex flex-column gap-2';
    history.forEach((entry) => {
      const row = document.createElement('div');
      row.className = `alerts-item alerts-item-${entry.variant}`;
      const icon = document.createElement('i');
      icon.className = `bi ${ALERT_META[entry.variant].icon} app-toast-icon`;
      icon.setAttribute('aria-hidden', 'true');
      const txtWrap = document.createElement('div');
      txtWrap.textContent = entry.message;
      const timeEl = document.createElement('span');
      timeEl.className = 'alerts-item-time';
      timeEl.textContent = entry.time;
      txtWrap.append(timeEl);
      row.append(icon, txtWrap);
      list.append(row);
    });
    group.append(list);
    body.append(group);
  }
}

function recordNotificationHistory(message, variant) {
  if (!message) return;
  appState.notifications.history.unshift({
    message,
    variant,
    time: currentTimeLabel(),
  });
  if (appState.notifications.history.length > 15) {
    appState.notifications.history.length = 15;
  }
  renderAlertsCenter();
}

function showToast(message, type = 'info', options = {}) {
  const stack = document.getElementById('appToastStack');
  const {
    title = '',
    lines = null,
    hint = '',
    duration = TOAST_DEFAULT_DURATION_MS,
    recordHistory = true,
  } = options;
  if (!stack || (!message && (!Array.isArray(lines) || !lines.length))) return;
  syncTopbarHeightVar();

  const variant = ALERT_META[type] ? type : 'info';
  if (recordHistory) {
    const historyText = message || (Array.isArray(lines) ? lines.join(' • ') : '');
    recordNotificationHistory(historyText, variant);
  }

  while (stack.children.length >= 3) {
    stack.firstElementChild.remove();
  }
  const toast = document.createElement('div');
  toast.className = `app-toast app-toast-${variant}`;
  toast.style.setProperty('--toast-duration', `${duration}ms`);
  toast.setAttribute('role', variant === 'danger' ? 'alert' : 'status');

  const icon = document.createElement('i');
  icon.className = `bi ${ALERT_META[variant].icon} app-toast-icon`;
  icon.setAttribute('aria-hidden', 'true');

  const body = document.createElement('div');
  body.className = 'app-toast-body';
  if (title) {
    const titleEl = document.createElement('div');
    titleEl.className = 'app-toast-title';
    titleEl.textContent = title;
    body.append(titleEl);
  }
  if (Array.isArray(lines) && lines.length) {
    const ul = document.createElement('ul');
    ul.className = 'app-toast-lines';
    lines.forEach((lineText) => {
      const li = document.createElement('li');
      li.textContent = lineText;
      ul.append(li);
    });
    body.append(ul);
  } else if (message) {
    const msgEl = document.createElement('div');
    msgEl.textContent = message;
    body.append(msgEl);
  }
  if (hint) {
    const hintEl = document.createElement('div');
    hintEl.className = 'app-toast-hint';
    hintEl.textContent = hint;
    body.append(hintEl);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'app-toast-close';
  closeBtn.setAttribute('aria-label', 'Đóng thông báo');
  closeBtn.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';

  const progress = document.createElement('div');
  progress.className = 'app-toast-progress';
  progress.setAttribute('aria-hidden', 'true');

  let remaining = duration;
  let startedAt = Date.now();
  let timer = null;
  let removed = false;

  const dismissToast = () => {
    if (removed) return;
    removed = true;
    if (timer) clearTimeout(timer);
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 220);
  };

  const startTimer = () => {
    if (removed) return;
    startedAt = Date.now();
    timer = setTimeout(dismissToast, Math.max(400, remaining));
  };

  const pauseTimer = () => {
    if (removed || !timer) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(400, remaining - (Date.now() - startedAt));
  };

  toast.addEventListener('mouseenter', pauseTimer);
  toast.addEventListener('focusin', pauseTimer);
  toast.addEventListener('mouseleave', startTimer);
  toast.addEventListener('focusout', startTimer);
  closeBtn.addEventListener('click', dismissToast);

  toast.append(icon, body, closeBtn, progress);
  stack.append(toast);
  startTimer();
}

function getModalInstance(modalId) {
  const modalEl = document.getElementById(modalId);
  if (!modalEl || typeof bootstrap === 'undefined' || !bootstrap.Modal) return null;
  return bootstrap.Modal.getOrCreateInstance(modalEl);
}

function confirmAction(message, options = {}) {
  const {
    title = 'Xác nhận thao tác',
    confirmLabel = 'Xác nhận',
    confirmVariant = 'danger',
  } = options;
  const modalEl = document.getElementById('confirmModal');
  if (!modalEl || typeof bootstrap === 'undefined' || !bootstrap.Modal) {
    return Promise.resolve(window.confirm(message));
  }

  const openConfirm = () => new Promise((resolve) => {
    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalBody').textContent = message;
    const okBtn = document.getElementById('confirmModalOkBtn');
    okBtn.textContent = confirmLabel;
    okBtn.className = `btn btn-${confirmVariant}`;

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    let confirmed = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      okBtn.removeEventListener('click', onConfirm);
      modalEl.removeEventListener('hidden.bs.modal', onHidden);
      resolve(result);
    };
    const onConfirm = () => {
      confirmed = true;
      modal.hide();
    };
    const onHidden = () => {
      finish(confirmed);
    };
    okBtn.addEventListener('click', onConfirm);
    modalEl.addEventListener('hidden.bs.modal', onHidden);
    modal.show();
  });

  if (modalEl.classList.contains('show')) {
    return new Promise((resolve) => {
      modalEl.addEventListener('hidden.bs.modal', () => {
        openConfirm().then(resolve);
      }, { once: true });
      bootstrap.Modal.getOrCreateInstance(modalEl).hide();
    });
  }
  return openConfirm();
}

async function withButtonLoading(btn, loadingText, taskFn) {
  setButtonLoading(btn, true, loadingText);
  try {
    return await taskFn();
  } finally {
    setButtonLoading(btn, false);
  }
}

function setAuthAlert(message = '', type = 'danger') {
  renderStructuredAlert(document.getElementById('authAlert'), message, type, false);
}

function setError(message = '') {
  if (message && !appState.user && document.getElementById('appPanel')?.hidden) {
    return;
  }
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
  if (message) {
    showToast(message, 'danger');
  }
}

function setSuccess(message = '') {
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
  if (message) {
    showToast(message, 'success');
  }
}

function setButtonLoading(btn, isLoading, loadingText = 'Đang xử lý...') {
  if (!btn) return;
  if (isLoading) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('is-loading');
    btn.setAttribute('aria-busy', 'true');
    btn.replaceChildren();
    const spinner = document.createElement('span');
    spinner.className = 'spinner-border spinner-border-sm btn-spinner';
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = loadingText;
    btn.append(spinner, text);
  } else {
    btn.disabled = false;
    btn.classList.remove('is-loading');
    btn.removeAttribute('aria-busy');
    if (btn.dataset.originalHtml !== undefined) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

function createEmptyStateNode(iconClass, title, description = '', compact = false) {
  const wrap = document.createElement('div');
  wrap.className = `empty-state${compact ? ' empty-state-compact' : ''}`;
  const iconBox = document.createElement('div');
  iconBox.className = 'empty-state-icon';
  const icon = document.createElement('i');
  icon.className = `bi ${iconClass}`;
  icon.setAttribute('aria-hidden', 'true');
  iconBox.append(icon);
  const titleEl = document.createElement('div');
  titleEl.className = 'empty-state-title';
  titleEl.textContent = title;
  wrap.append(iconBox, titleEl);
  if (description) {
    const descEl = document.createElement('div');
    descEl.className = 'empty-state-desc';
    descEl.textContent = description;
    wrap.append(descEl);
  }
  return wrap;
}

function renderTableEmptyState(tbody, colSpan, iconClass, title, description = '', compact = true) {
  if (!tbody) return;
  tbody.replaceChildren();
  const row = tbody.insertRow();
  row.className = 'table-empty-row';
  const cell = row.insertCell();
  cell.colSpan = colSpan;
  cell.className = 'border-0 p-2';
  cell.append(createEmptyStateNode(iconClass, title, description, compact));
}

function renderTableSkeleton(tbodyId, colSpan, rowsCount = 3) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody || tbody.rows.length > 0 && !tbody.querySelector('.table-empty-row')) return;
  tbody.replaceChildren();
  for (let i = 0; i < rowsCount; i += 1) {
    const row = tbody.insertRow();
    row.className = 'table-empty-row';
    const cell = row.insertCell();
    cell.colSpan = colSpan;
    const wrap = document.createElement('div');
    wrap.className = 'skeleton-row-wrap';
    const line1 = document.createElement('span');
    line1.className = 'skeleton skeleton-line';
    const line2 = document.createElement('span');
    line2.className = 'skeleton skeleton-line skeleton-line-sm';
    wrap.append(line1, line2);
    cell.append(wrap);
  }
}

function setChartEmpty(canvasId, isEmpty, title, description) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || !canvas.parentElement) return;
  const wrap = canvas.parentElement;
  let overlay = wrap.querySelector('.chart-empty-overlay');
  if (isEmpty) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'chart-empty-overlay';
      wrap.append(overlay);
    }
    overlay.replaceChildren(createEmptyStateNode('bi-bar-chart', title, description, true));
  } else if (overlay) {
    overlay.remove();
  }
}

async function requestJson(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && appState.csrfToken) {
    headers.set('X-CSRF-Token', appState.csrfToken);
  }
  const response = await fetch(url, { ...options, headers });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Máy chủ trả về dữ liệu không hợp lệ.');
  }
  if (!response.ok) {
    if (response.status === 401 && appState.user) {
      resetUiToLogin('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'warning');
      const authError = new Error(payload.error || 'Phiên đăng nhập đã hết hạn.');
      authError.isAuthExpired = true;
      throw authError;
    }
    throw new Error(payload.error || `Yêu cầu thất bại (${response.status}).`);
  }
  return payload;
}

function destroyCharts() {
  Object.values(chartInstances).forEach((chart) => chart.destroy());
  Object.keys(chartInstances).forEach((key) => delete chartInstances[key]);
  ['trendLegend', 'donutLegend', 'budgetLegend', 'dailyLegend'].forEach(clearElement);
  const centerEl = document.getElementById('donutCenterLabel');
  if (centerEl) {
    centerEl.replaceChildren();
    centerEl.hidden = true;
  }
}

function clearElement(id) {
  const el = document.getElementById(id);
  if (el) el.replaceChildren();
}

function applyResponsiveTableLabels(tbody) {
  if (!tbody) return;
  const table = tbody.closest('table');
  if (!table) return;
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => ({
    label: th.textContent.trim(),
    priority: th.dataset.priority || '',
    wrap: th.dataset.wrap === 'true',
  }));
  if (!headers.length) return;

  Array.from(tbody.rows).forEach((row) => {
    if (row.cells.length === 1 && row.cells[0].colSpan > 1) {
      row.classList.add('table-empty-row');
      return;
    }
    row.classList.remove('table-empty-row');
    Array.from(row.cells).forEach((cell, idx) => {
      const meta = headers[idx];
      if (!meta) return;
      cell.dataset.label = meta.label;
      if (meta.priority === 'primary') cell.classList.add('cell-primary');
      if (meta.priority === 'low') cell.classList.add('cell-low');
      if (meta.priority === 'actions') cell.classList.add('cell-actions');
      if (meta.wrap) cell.classList.add('cell-wrap');
    });
  });
}

const DESKTOP_SIDEBAR_MQ = window.matchMedia('(min-width: 1024px)');
let lastFocusedBeforeDrawer = null;

function getSidebarFocusableElements() {
  const sidebar = document.getElementById('appSidebar');
  if (!sidebar) return [];
  return Array.from(
    sidebar.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
  ).filter((el) => {
    if (el.closest('[hidden]')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
  });
}

function isMobileSidebarOpen() {
  const sidebar = document.getElementById('appSidebar');
  return Boolean(sidebar && sidebar.classList.contains('open'));
}

function openMobileSidebar() {
  if (DESKTOP_SIDEBAR_MQ.matches) return;
  const sidebar = document.getElementById('appSidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const menuBtn = document.getElementById('mobileMenuBtn');
  if (!sidebar || !backdrop) return;

  lastFocusedBeforeDrawer = document.activeElement instanceof HTMLElement ? document.activeElement : menuBtn;
  sidebar.classList.add('open');
  sidebar.setAttribute('role', 'dialog');
  sidebar.setAttribute('aria-modal', 'true');
  backdrop.classList.add('show');
  backdrop.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');

  requestAnimationFrame(() => {
    const closeBtn = document.getElementById('closeSidebarBtn');
    const focusables = getSidebarFocusableElements();
    const target = (closeBtn && focusables.includes(closeBtn)) ? closeBtn : focusables[0];
    if (target) target.focus();
  });
}

function closeMobileSidebar(options = {}) {
  const { restoreFocus = false } = options;
  const sidebar = document.getElementById('appSidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const menuBtn = document.getElementById('mobileMenuBtn');
  const wasOpen = isMobileSidebarOpen();

  if (sidebar) {
    sidebar.classList.remove('open');
    sidebar.removeAttribute('role');
    sidebar.removeAttribute('aria-modal');
  }
  if (backdrop) {
    backdrop.classList.remove('show');
    backdrop.setAttribute('aria-hidden', 'true');
  }
  document.body.classList.remove('drawer-open');
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');

  if (wasOpen && restoreFocus) {
    const returnEl = (lastFocusedBeforeDrawer && document.contains(lastFocusedBeforeDrawer) && lastFocusedBeforeDrawer.offsetParent !== null)
      ? lastFocusedBeforeDrawer
      : menuBtn;
    if (returnEl && typeof returnEl.focus === 'function') {
      returnEl.focus();
    }
  }
  lastFocusedBeforeDrawer = null;
}

function handleDrawerKeydown(event) {
  if (!isMobileSidebarOpen()) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMobileSidebar({ restoreFocus: true });
    return;
  }
  if (event.key === 'Tab') {
    const focusables = getSidebarFocusableElements();
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}

function switchSection(sectionKey) {
  appState.activeSection = sectionKey;
  document.querySelectorAll('.workspace-section').forEach((sec) => {
    sec.hidden = sec.id !== `sec-${sectionKey}`;
  });
  document.querySelectorAll('.sidebar-link').forEach((btn) => {
    const isActive = btn.dataset.section === sectionKey;
    btn.classList.toggle('active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
  const meta = SECTION_META[sectionKey];
  if (meta) {
    document.getElementById('topbarTitle').textContent = meta.title;
    document.getElementById('topbarSubtitle').textContent = meta.subtitle;
  }
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
  closeMobileSidebar({ restoreFocus: false });

  if (sectionKey === 'userOverview' && appState.lastDashboardData) {
    requestAnimationFrame(() => {
      if (appState.activeSection !== 'userOverview' || !appState.lastDashboardData) return;
      if (appState.chartsDirty || Object.keys(chartInstances).length === 0) {
        appState.chartsDirty = false;
        try {
          renderCharts(appState.lastDashboardData);
        } catch (error) {
          setError(error.message);
        }
      } else {
        Object.values(chartInstances).forEach((chart) => {
          if (chart && typeof chart.resize === 'function') chart.resize();
        });
      }
    });
  }
}

function closeAllOpenModals() {
  if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
    document.querySelectorAll('.modal.show').forEach((modalEl) => {
      const instance = bootstrap.Modal.getInstance(modalEl);
      if (instance) instance.hide();
    });
  }
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => backdrop.remove());
  document.body.classList.remove('modal-open');
  document.body.style.removeProperty('overflow');
  document.body.style.removeProperty('padding-right');
}

function resetUiToLogin(message = '', type = 'info') {
  closeMobileSidebar({ restoreFocus: false });
  closeAllOpenModals();
  appState.user = null;
  appState.permissions = [];
  appState.csrfToken = '';
  appState.wallets = [];
  appState.categories = [];
  appState.tags = [];
  appState.lastDashboardData = null;
  appState.chartsDirty = false;
  appState.editingResource = null;
  appState.notifications = {
    alerts: [],
    limitations: [],
    history: [],
    lastInsightSig: '',
    lastLimitationSig: '',
  };
  destroyCharts();
  clearElement('appToastStack');
  renderAlertsCenter();
  [
    'transactionRows', 'invoiceRows', 'forecastRows', 'anomalyRows',
    'walletCardsGrid', 'userCategoryRows', 'budgetRows', 'recurringRows', 'goalRows', 'tagList',
    'adminCategoryTotalsRows', 'adminModelRows', 'adminUsersRows', 'adminCategoriesRows',
    'adminLabelsRows', 'adminErrorLogsRows', 'adminAuditLogsRows',
    'simulationResult', 'olsComparison', 'adminRetrainCard',
    'accountResult', 'csvResult', 'jsonResult', 'invoiceResult',
    'insightBox', 'forecastLimitations',
  ].forEach(clearElement);

  const simBox = document.getElementById('simulationResult');
  if (simBox) simBox.className = 'mt-3 small';
  const retrainCard = document.getElementById('adminRetrainCard');
  if (retrainCard) retrainCard.classList.add('d-none');
  const fcLim = document.getElementById('forecastLimitations');
  if (fcLim) fcLim.classList.add('d-none');

  const kpiDefaults = {
    kpiThu: '0 đ',
    kpiChi: '0 đ',
    kpiDu: '0 đ',
    kpiWalletBalance: 'Tổng số dư ví: 0 đ',
    kpiSave: '0%',
    kpiForecast: '0 đ',
    kpiForecastConfidence: 'Ước tính theo thói quen chi',
    fcAlreadySpent: '0 đ',
    fcRemaining: '0 đ',
    fcEstimated: '0 đ',
    fcStatusBadge: '—',
    fcNextTotal: '0 đ',
    fcNextRange: '—',
  };
  Object.entries(kpiDefaults).forEach(([id, text]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  });

  ['typeFilter', 'tagFilter', 'searchFilter', 'adminLogSeverity'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  document.getElementById('appPanel').hidden = true;
  document.getElementById('userWorkspace').hidden = true;
  document.getElementById('adminWorkspace').hidden = true;
  document.getElementById('userSidebarNav').hidden = true;
  document.getElementById('adminSidebarNav').hidden = true;
  document.getElementById('userTopbarTools').hidden = true;
  document.getElementById('adminTopbarTools').hidden = true;
  document.getElementById('authPanel').hidden = false;
  setAuthAlert(message, type);
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
}

function statusBadge(status) {
  const badge = document.createElement('span');
  badge.className = 'status-badge';
  const labels = {
    Matched: 'Đã khớp',
    Pending: 'Chờ duyệt',
    Unmatched: 'Chưa đối soát',
    pending: 'Chờ phản hồi',
    correct: 'Đúng bất thường',
    false_positive: 'Báo sai',
    active: 'Hoạt động',
    completed: 'Hoàn thành',
    paused: 'Tạm dừng',
    inactive: 'Đã khóa',
    failed: 'Thất bại',
  };
  badge.textContent = labels[status] || status;
  if (['Matched', 'correct', 'active', 'completed'].includes(status)) {
    badge.classList.add('status-success');
  } else if (['Pending', 'pending', 'paused'].includes(status)) {
    badge.classList.add('status-warning');
  } else if (['false_positive', 'failed', 'inactive'].includes(status)) {
    badge.classList.add('status-danger');
  } else {
    badge.classList.add('status-neutral');
  }
  return badge;
}

function updateExportLinks() {
  const month = document.getElementById('monthFilter').value;
  const suffix = month ? `&month=${encodeURIComponent(month)}` : '';
  document.getElementById('exportCsvLink').href = `api/export.php?format=csv${suffix}`;
  document.getElementById('exportJsonLink').href = `api/export.php?format=json${suffix}`;
}

/* ==================== USER WORKSPACE ==================== */

function createAreaGradient(canvas, hexColor, topAlpha = 0.28, bottomAlpha = 0.01) {
  const ctx = canvas.getContext('2d');
  const height = canvas.clientHeight || 220;
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, hexToRgba(hexColor, topAlpha));
  gradient.addColorStop(1, hexToRgba(hexColor, bottomAlpha));
  return gradient;
}

function renderInlineChartLegend(containerId, chart, items) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  items.forEach((item) => {
    const isInteractive = item.datasetIndex !== undefined && chart;
    const el = document.createElement(isInteractive ? 'button' : 'span');
    if (isInteractive) el.type = 'button';
    el.className = `chart-legend-pill${isInteractive ? '' : ' is-static'}`;

    const swatch = document.createElement('span');
    swatch.className = item.style === 'line' ? 'chart-legend-line' : 'chart-legend-dot';
    swatch.style.backgroundColor = item.color;
    const text = document.createElement('span');
    text.textContent = item.label;
    el.append(swatch, text);

    if (isInteractive) {
      el.addEventListener('click', () => {
        const visible = chart.isDatasetVisible(item.datasetIndex);
        chart.setDatasetVisibility(item.datasetIndex, !visible);
        el.classList.toggle('is-hidden', visible);
        el.setAttribute('aria-pressed', String(!visible));
        chart.update();
      });
    }
    container.append(el);
  });
}

function updateDonutCenter(totalAmount, visibleCount) {
  const centerEl = document.getElementById('donutCenterLabel');
  if (!centerEl) return;
  centerEl.replaceChildren();
  const title = document.createElement('div');
  title.className = 'donut-center-title';
  title.textContent = visibleCount > 0 ? 'Tổng chi' : 'Đã ẩn hết';
  const val = document.createElement('div');
  val.className = 'donut-center-value';
  val.textContent = formatCompactVnd(totalAmount);
  val.title = formatVnd(totalAmount);
  centerEl.append(title, val);
  centerEl.hidden = false;
}

function renderDonutLegend(containerId, chart, rows, colors) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  const grandTotal = rows.reduce((sum, r) => sum + Number(r.total || 0), 0);
  updateDonutCenter(grandTotal, rows.length);

  rows.forEach((row, idx) => {
    const amount = Number(row.total || 0);
    const pct = grandTotal > 0 ? ((amount / grandTotal) * 100).toFixed(1) : '0.0';
    const color = colors[idx % colors.length];

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'donut-legend-item';
    btn.title = `${row.name}: ${formatVnd(amount)} (${pct}%)`;

    const dot = document.createElement('span');
    dot.className = 'chart-legend-dot';
    dot.style.backgroundColor = color;

    const nameEl = document.createElement('span');
    nameEl.className = 'donut-legend-name';
    nameEl.textContent = row.name;

    const pctEl = document.createElement('span');
    pctEl.className = 'donut-legend-pct';
    pctEl.textContent = `${pct}%`;

    const amtEl = document.createElement('span');
    amtEl.className = 'donut-legend-amt';
    amtEl.textContent = formatCompactVnd(amount);

    btn.append(dot, nameEl, pctEl, amtEl);
    btn.addEventListener('click', () => {
      chart.toggleDataVisibility(idx);
      const isVisible = chart.getDataVisibility(idx);
      btn.classList.toggle('is-hidden', !isVisible);
      btn.setAttribute('aria-pressed', String(isVisible));
      chart.update();

      let visibleTotal = 0;
      let visibleCount = 0;
      rows.forEach((r, i) => {
        if (chart.getDataVisibility(i)) {
          visibleTotal += Number(r.total || 0);
          visibleCount += 1;
        }
      });
      updateDonutCenter(visibleTotal, visibleCount);
    });
    container.append(btn);
  });
}

function renderCharts(data) {
  if (typeof Chart === 'undefined') {
    throw new Error('Không tải được Chart.js. Vui lòng tải lại trang.');
  }
  destroyCharts();
  const theme = getChartTheme(document.getElementById('trendChart'));
  const isCompactViewport = window.innerWidth <= 480;
  appState.lastChartCompact = isCompactViewport;
  const tickFontSize = isCompactViewport ? 10 : 12;
  const formatAxisVnd = (value) => (isCompactViewport ? formatCompactVnd(value) : formatVnd(value));

  Chart.defaults.font.family = theme.font;
  Chart.defaults.font.size = tickFontSize;
  Chart.defaults.color = theme.axis;

  const commonTooltip = {
    backgroundColor: theme.tooltipBg,
    titleColor: '#f8fafc',
    bodyColor: '#e2e8f0',
    borderColor: 'rgba(148, 163, 184, 0.25)',
    borderWidth: 1,
    padding: 10,
    cornerRadius: 8,
    displayColors: true,
    boxPadding: 5,
  };

  const hasTrend = Array.isArray(data.trend) && data.trend.some((row) => Number(row.thu) > 0 || Number(row.chi) > 0);
  setChartEmpty('trendChart', !hasTrend, 'Chưa có dữ liệu dòng tiền 6 tháng', 'Thêm giao dịch thu hoặc chi để hệ thống vẽ biểu đồ xu hướng.');
  if (hasTrend) {
    chartInstances.trend = new Chart(document.getElementById('trendChart'), {
      data: {
        labels: data.trend.map((row) => isCompactViewport ? String(row.ym).slice(5) : row.ym),
        datasets: [
          { type: 'bar', label: 'Tổng thu', data: data.trend.map((row) => Number(row.thu)), backgroundColor: theme.income, borderRadius: 5, maxBarThickness: 28 },
          { type: 'bar', label: 'Tổng chi', data: data.trend.map((row) => Number(row.chi)), backgroundColor: theme.expense, borderRadius: 5, maxBarThickness: 28 },
          {
            type: 'line',
            label: 'Số dư ròng',
            data: data.trend.map((row) => Number(row.thu) - Number(row.chi)),
            borderColor: theme.balance,
            backgroundColor: theme.balance,
            borderWidth: 2.5,
            pointRadius: isCompactViewport ? 2.5 : 3.5,
            pointHoverRadius: 5,
            tension: 0.32,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { ...commonTooltip, callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${formatVnd(ctx.raw)}` } },
        },
        scales: {
          x: { border: { display: false }, grid: { display: false }, ticks: { color: theme.axis, maxRotation: 0, autoSkip: true, font: { size: tickFontSize } } },
          y: {
            border: { display: false, dash: [4, 4] },
            grid: { color: theme.grid, tickLength: 0 },
            ticks: { color: theme.axis, maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: formatAxisVnd },
          },
        },
      },
    });
    renderInlineChartLegend('trendLegend', chartInstances.trend, [
      { label: 'Tổng thu', color: theme.income, datasetIndex: 0 },
      { label: 'Tổng chi', color: theme.expense, datasetIndex: 1 },
      { label: 'Số dư ròng', color: theme.balance, datasetIndex: 2, style: 'line' },
    ]);
  }

  const hasCategories = Array.isArray(data.categories) && data.categories.some((row) => Number(row.total) > 0);
  setChartEmpty('donutChart', !hasCategories, 'Chưa có chi tiêu theo danh mục', 'Các khoản chi trong kỳ này sẽ hiển thị tỷ trọng tại đây.');
  if (hasCategories) {
    const donutCanvas = document.getElementById('donutChart');
    const donutTheme = getChartTheme(donutCanvas);
    const activeRows = data.categories.filter((row) => Number(row.total) > 0);
    const sliceColors = activeRows.map((_, idx) => donutTheme.palette[idx % donutTheme.palette.length]);
    const grandTotal = activeRows.reduce((sum, r) => sum + Number(r.total), 0);

    chartInstances.donut = new Chart(donutCanvas, {
      type: 'doughnut',
      data: {
        labels: activeRows.map((row) => row.name),
        datasets: [{
          data: activeRows.map((row) => Number(row.total)),
          backgroundColor: sliceColors,
          borderColor: donutTheme.surface,
          borderWidth: 2,
          borderRadius: 4,
          hoverOffset: 6,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: { display: false },
          tooltip: {
            ...commonTooltip,
            callbacks: {
              label: (ctx) => {
                const pct = grandTotal > 0 ? ((Number(ctx.raw) / grandTotal) * 100).toFixed(1) : '0.0';
                return ` ${ctx.label}: ${formatVnd(ctx.raw)} (${pct}%)`;
              },
            },
          },
        },
      },
    });
    renderDonutLegend('donutLegend', chartInstances.donut, activeRows, sliceColors);
  }

  const hasBudgets = Array.isArray(data.budgets) && data.budgets.length > 0;
  setChartEmpty('budgetChart', !hasBudgets, 'Chưa thiết lập ngân sách kỳ này', 'Vào mục Ngân sách & Kế hoạch để đặt hạn mức chi tiêu theo tháng.');
  if (hasBudgets) {
    const budgetMeta = data.budgets.map((row) => {
      const limit = Number(row.limit_amount);
      const actual = Number(row.actual_amount);
      const zeroExceeded = limit <= 0 && actual > 0;
      const pct = limit > 0 ? Number((actual / limit * 100).toFixed(1)) : (zeroExceeded ? 100 : 0);
      return { limit, actual, zeroExceeded, pct };
    });
    chartInstances.budget = new Chart(document.getElementById('budgetChart'), {
      type: 'bar',
      data: {
        labels: data.budgets.map((row) => row.name),
        datasets: [{
          label: 'Đã sử dụng (%)',
          data: budgetMeta.map((m) => m.pct),
          borderRadius: 6,
          maxBarThickness: 22,
          backgroundColor: budgetMeta.map((m) => (m.zeroExceeded || m.pct > 100) ? theme.expense : (m.pct >= 85 ? theme.warning : theme.income)),
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            ...commonTooltip,
            callbacks: {
              label: (ctx) => {
                const m = budgetMeta[ctx.dataIndex];
                if (m && m.zeroExceeded) {
                  return ` Vượt hạn mức (hạn mức 0 đ, đã chi ${formatVnd(m.actual)})`;
                }
                return ` ${ctx.raw}% (${formatVnd(m?.actual || 0)} / ${formatVnd(m?.limit || 0)})`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            border: { display: false, dash: [4, 4] },
            grid: { color: theme.grid, tickLength: 0 },
            ticks: { color: theme.axis, maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: (value) => `${value}%` },
          },
          y: { border: { display: false }, grid: { display: false }, ticks: { color: theme.axis, font: { size: tickFontSize } } },
        },
      },
    });
    renderInlineChartLegend('budgetLegend', null, [
      { label: '< 85%', color: theme.income },
      { label: '85–100%', color: theme.warning },
      { label: '> 100%', color: theme.expense },
    ]);
  }

  const hasDaily = Array.isArray(data.daily) && data.daily.some((row) => Number(row.thu) > 0 || Number(row.chi) > 0);
  setChartEmpty('dailyChart', !hasDaily, 'Chưa có biến động thu chi theo ngày', 'Ghi nhận giao dịch trong kỳ để xem dòng tiền từng ngày.');
  if (hasDaily) {
    const dailyCanvas = document.getElementById('dailyChart');
    const incomeGradient = createAreaGradient(dailyCanvas, theme.income, 0.28, 0.01);
    const expenseGradient = createAreaGradient(dailyCanvas, theme.expense, 0.26, 0.01);

    chartInstances.daily = new Chart(dailyCanvas, {
      type: 'line',
      data: {
        labels: data.daily.map((row) => row.day.slice(8)),
        datasets: [
          {
            label: 'Thu',
            data: data.daily.map((row) => Number(row.thu)),
            borderColor: theme.income,
            backgroundColor: incomeGradient,
            borderWidth: 2.25,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: theme.income,
            pointHoverBorderColor: theme.surface,
            pointHoverBorderWidth: 2,
            tension: 0.32,
          },
          {
            label: 'Chi',
            data: data.daily.map((row) => Number(row.chi)),
            borderColor: theme.expense,
            backgroundColor: expenseGradient,
            borderWidth: 2.25,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: theme.expense,
            pointHoverBorderColor: theme.surface,
            pointHoverBorderWidth: 2,
            tension: 0.32,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...commonTooltip,
            callbacks: {
              title: (items) => (items.length ? `Ngày ${items[0].label}` : ''),
              label: (ctx) => ` ${ctx.dataset.label}: ${formatVnd(ctx.raw)}`,
            },
          },
        },
        scales: {
          x: {
            border: { display: false },
            grid: { display: false },
            ticks: { color: theme.axis, maxTicksLimit: isCompactViewport ? 6 : 12, autoSkip: true, maxRotation: 0, font: { size: tickFontSize } },
          },
          y: {
            beginAtZero: true,
            border: { display: false, dash: [4, 4] },
            grid: { color: theme.grid, tickLength: 0 },
            ticks: { color: theme.axis, maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: formatAxisVnd },
          },
        },
      },
    });
    renderInlineChartLegend('dailyLegend', chartInstances.daily, [
      { label: 'Thu', color: theme.income, datasetIndex: 0 },
      { label: 'Chi', color: theme.expense, datasetIndex: 1 },
    ]);
  }
}

function renderInsights(insights) {
  const list = Array.isArray(insights) ? insights.filter(Boolean) : [];
  appState.notifications.alerts = list;
  renderAlertsCenter();

  const month = document.getElementById('monthFilter')?.value || '';
  const sig = `${month}|${list.join('||')}`;
  if (!list.length) {
    appState.notifications.lastInsightSig = sig;
    return;
  }
  if (sig === appState.notifications.lastInsightSig) {
    return;
  }
  appState.notifications.lastInsightSig = sig;

  const hasDanger = list.some((msg) => classifyInsightSeverity(msg) === 'danger');
  const hasWarning = list.some((msg) => classifyInsightSeverity(msg) === 'warning');
  const toastVariant = hasDanger ? 'danger' : (hasWarning ? 'warning' : 'info');
  const previewLines = list.slice(0, 2);
  const remainingCount = list.length - previewLines.length;
  showToast('', toastVariant, {
    title: hasDanger || hasWarning ? `Cảnh báo tài chính kỳ ${month}` : `Phân tích nhanh kỳ ${month}`,
    lines: previewLines,
    hint: remainingCount > 0
      ? `Còn ${remainingCount} cảnh báo khác — bấm biểu tượng chuông trên thanh tiêu đề để xem đủ.`
      : 'Bạn có thể xem lại bất cứ lúc nào tại biểu tượng chuông phía trên.',
    duration: TOAST_DEFAULT_DURATION_MS,
    recordHistory: false,
  });
}

async function loadDashboard() {
  const month = document.getElementById('monthFilter').value;
  const data = await requestJson(`api/dashboard_stats.php?action=refresh&month=${encodeURIComponent(month)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  appState.lastDashboardData = data;
  document.getElementById('kpiThu').textContent = formatVnd(data.kpi.total_income);
  document.getElementById('kpiChi').textContent = formatVnd(data.kpi.total_expense);
  document.getElementById('kpiDu').textContent = formatVnd(data.kpi.net_balance);
  document.getElementById('kpiWalletBalance').textContent = `Tổng số dư ví: ${formatVnd(data.kpi.total_wallet_balance)}`;
  document.getElementById('kpiSave').textContent = `${data.kpi.savings_rate}%`;
  const olsBox = document.getElementById('olsComparison');
  if (olsBox && data.ml && data.ml.forecast) {
    olsBox.textContent = `Ước tính tham chiếu theo xu hướng các tháng trước: ${formatVnd(data.ml.forecast.next_month_expense)} ` +
      `(độ tin cậy ${(Number(data.ml.forecast.confidence) * 100).toFixed(1)}% — ${data.ml.forecast.explanation})`;
  }
  renderInsights(data.insights);
  const overviewSection = document.getElementById('sec-userOverview');
  if (overviewSection && overviewSection.hidden) {
    appState.chartsDirty = true;
  } else {
    appState.chartsDirty = false;
    renderCharts(data);
  }
}

async function loadForecast() {
  const month = document.getElementById('monthFilter').value;
  const data = await requestJson(`api/forecast.php?action=refresh&month=${encodeURIComponent(month)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });

  document.getElementById('kpiForecast').textContent = formatVnd(data.next_month.total);
  document.getElementById('kpiForecastConfidence').textContent =
    `${formatVnd(data.next_month.min_amount)} – ${formatVnd(data.next_month.max_amount)} • ${(Number(data.next_month.confidence) * 100).toFixed(1)}%`;

  document.getElementById('fcAlreadySpent').textContent = formatVnd(data.this_month.already_spent);
  document.getElementById('fcRemaining').textContent = formatVnd(data.this_month.remaining_expected);
  document.getElementById('fcEstimated').textContent = formatVnd(data.this_month.estimated_total);
  document.getElementById('fcStatusBadge').textContent = `Trạng thái: ${data.this_month.status}`;
  document.getElementById('fcNextTotal').textContent = formatVnd(data.next_month.total);
  document.getElementById('fcNextRange').textContent =
    `Khoảng ${formatVnd(data.next_month.min_amount)}–${formatVnd(data.next_month.max_amount)} (${(Number(data.next_month.confidence) * 100).toFixed(1)}%)`;

  const limitations = Array.isArray(data.limitations) ? data.limitations.filter(Boolean) : [];
  appState.notifications.limitations = limitations;
  renderAlertsCenter();
  const limSig = `${month}|${limitations.join('||')}`;
  if (limitations.length && limSig !== appState.notifications.lastLimitationSig) {
    appState.notifications.lastLimitationSig = limSig;
    if (appState.activeSection === 'userForecastMl') {
      showToast('', 'warning', {
        title: 'Lưu ý độ tin cậy dự báo',
        lines: limitations.slice(0, 2),
        hint: 'Xem đầy đủ tại biểu tượng chuông trên thanh tiêu đề.',
        duration: TOAST_DEFAULT_DURATION_MS,
        recordHistory: false,
      });
    }
  } else if (!limitations.length) {
    appState.notifications.lastLimitationSig = limSig;
  }

  const body = document.getElementById('forecastRows');
  body.replaceChildren();
  const layerLabels = { fixed: 'Cố định', variable: 'Biến đổi', seasonal: 'Mùa vụ' };
  if (!data.next_month.items.length) {
    renderTableEmptyState(body, 7, 'bi-stars', 'Chưa đủ dữ liệu dự báo tháng tới', 'Hãy ghi nhận thêm giao dịch hoặc tạo khoản chi định kỳ để hệ thống ước tính chính xác hơn.');
    return;
  }
  data.next_month.items.forEach((item) => {
    const row = body.insertRow();
    row.insertCell().textContent = item.item_name;
    const layerCell = row.insertCell();
    const b = document.createElement('span');
    b.className = `status-badge ${item.layer === 'fixed' ? 'status-info' : (item.layer === 'seasonal' ? 'status-warning' : 'status-neutral')}`;
    b.textContent = layerLabels[item.layer] || item.layer;
    layerCell.append(b);
    row.insertCell().textContent = item.expected_date || 'Theo xu hướng';
    const amount = row.insertCell();
    amount.className = 'text-end fw-semibold';
    amount.textContent = formatVnd(item.amount);
    row.insertCell().textContent =
      `${formatVnd(item.min_amount)}–${formatVnd(item.max_amount)} (${Math.round(Number(item.confidence) * 100)}%)`;
    row.insertCell().textContent = item.difference_vs_previous === null ? '—' : formatVnd(item.difference_vs_previous);
    row.insertCell().textContent = item.basis;
  });
  applyResponsiveTableLabels(body);
}

async function loadAnomalies() {
  const payload = await requestJson('api/anomaly.php');
  const body = document.getElementById('anomalyRows');
  body.replaceChildren();
  if (!payload.alerts.length) {
    renderTableEmptyState(body, 5, 'bi-shield-check', 'Chưa có cảnh báo bất thường', 'Chi tiêu của bạn đang ổn định, không phát hiện giao dịch đột biến.');
    return;
  }
  payload.alerts.forEach((alert) => {
    const row = body.insertRow();
    row.insertCell().textContent = `${alert.transaction_date} · ${alert.description}`;
    const amt = row.insertCell();
    amt.className = 'text-end fw-semibold amount-expense';
    amt.textContent = formatVnd(alert.amount);
    row.insertCell().textContent = `${Math.round(Number(alert.confidence) * 100)}% (mức lệch ${Number(alert.score).toFixed(1)}x)`;
    row.insertCell().textContent = alert.reason;
    const feedback = row.insertCell();
    feedback.className = 'text-nowrap';
    if (alert.feedback === 'pending') {
      const correct = document.createElement('button');
      correct.type = 'button';
      correct.className = 'btn btn-sm btn-outline-success me-1';
      correct.textContent = 'Đúng';
      const falsePositive = document.createElement('button');
      falsePositive.type = 'button';
      falsePositive.className = 'btn btn-sm btn-outline-danger';
      falsePositive.textContent = 'Sai';
      correct.addEventListener('click', () => {
        falsePositive.disabled = true;
        sendAnomalyFeedback(alert.alert_id, 'correct', correct).finally(() => { falsePositive.disabled = false; });
      });
      falsePositive.addEventListener('click', () => {
        correct.disabled = true;
        sendAnomalyFeedback(alert.alert_id, 'false_positive', falsePositive).finally(() => { correct.disabled = false; });
      });
      feedback.append(correct, falsePositive);
    } else {
      feedback.append(statusBadge(alert.feedback));
    }
  });
  applyResponsiveTableLabels(body);
}

async function sendAnomalyFeedback(alertId, feedback, triggerBtn = null) {
  await withButtonLoading(triggerBtn, 'Đang lưu...', async () => {
    try {
      await requestJson('api/anomaly.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alert_id: alertId, feedback }),
      });
      setSuccess('Đã ghi nhận phản hồi cảnh báo.');
      await Promise.all([loadAnomalies(), loadDashboard()]);
    } catch (error) {
      setError(error.message);
    }
  });
}

async function loadTransactions() {
  const month = document.getElementById('monthFilter').value;
  const type = document.getElementById('typeFilter').value;
  const tagId = document.getElementById('tagFilter') ? document.getElementById('tagFilter').value : '';
  const query = document.getElementById('searchFilter').value.trim();
  const params = new URLSearchParams({ month });
  if (type) params.set('type', type);
  if (tagId) params.set('tag_id', tagId);
  if (query) params.set('q', query);

  const payload = await requestJson(`api/transactions.php?${params.toString()}`);
  const body = document.getElementById('transactionRows');
  body.replaceChildren();
  if (!payload.transactions.length) {
    renderTableEmptyState(body, 7, 'bi-arrow-left-right', 'Không có giao dịch nào trong kỳ', 'Thêm giao dịch mới ở biểu mẫu bên trên hoặc nới lỏng bộ lọc tìm kiếm.');
  } else {
    payload.transactions.forEach((tx) => {
      const row = body.insertRow();
      row.insertCell().textContent = tx.transaction_date;

      const typeCell = row.insertCell();
      const typeBadge = document.createElement('span');
      typeBadge.className = `status-badge ${tx.transaction_type === 'Thu' ? 'status-success' : (tx.transaction_type === 'Transfer' ? 'status-info' : 'status-danger')}`;
      typeBadge.textContent = tx.transaction_type === 'Transfer' ? 'Chuyển ví' : tx.transaction_type;
      typeCell.append(typeBadge);

      const descCell = row.insertCell();
      const desc = document.createElement('div');
      desc.className = 'fw-semibold';
      desc.textContent = tx.description;
      const cat = document.createElement('small');
      cat.className = 'text-secondary d-block';
      if (tx.transaction_type === 'Transfer') {
        cat.textContent = `${tx.wallet_name || '?'} → ${tx.counter_wallet_name || '?'}`;
      } else {
        const categoryName = tx.category_name || 'Chưa phân loại';
        const conf = Number(tx.category_confidence) || 0;
        cat.textContent = tx.category_source === 'ML'
          ? `${categoryName} • Tự gợi ý (${Math.round(conf * 100)}%)`
          : (tx.category_source === 'Default' ? `${categoryName} • Mặc định` : categoryName);
        cat.title = tx.category_explanation || '';
      }
      descCell.append(desc, cat);
      if (Array.isArray(tx.tags) && tx.tags.length) {
        const tagWrap = document.createElement('div');
        tagWrap.className = 'tx-tag-list';
        tx.tags.forEach((tg) => {
          const chip = document.createElement('span');
          chip.className = 'tx-tag-badge';
          chip.textContent = `#${tg.name}`;
          tagWrap.append(chip);
        });
        descCell.append(tagWrap);
      }

      row.insertCell().textContent = tx.wallet_name || '—';

      const amount = row.insertCell();
      amount.className = `text-end ${tx.transaction_type === 'Thu' ? 'amount-income' : (tx.transaction_type === 'Transfer' ? 'amount-transfer' : 'amount-expense')}`;
      amount.textContent = `${tx.transaction_type === 'Thu' ? '+' : (tx.transaction_type === 'Chi' ? '-' : '')}${formatVnd(tx.amount)}`;

      const reconcileCell = row.insertCell();
      if (tx.transaction_type === 'Chi') {
        reconcileCell.append(statusBadge(tx.reconcile_status));
      } else {
        const na = document.createElement('span');
        na.className = 'text-secondary small';
        na.textContent = '—';
        reconcileCell.append(na);
      }

      const actionCell = row.insertCell();
      actionCell.className = 'text-end text-nowrap';
      if (tx.transaction_type !== 'Transfer') {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-sm btn-outline-primary me-1';
        editBtn.textContent = 'Sửa';
        editBtn.addEventListener('click', () => openEditTransactionModal(tx));
        actionCell.append(editBtn);
      }
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-outline-danger';
      delBtn.textContent = 'Xóa';
      delBtn.addEventListener('click', () => deleteTransaction(tx.transaction_id, delBtn));
      actionCell.append(delBtn);
    });
  }
  applyResponsiveTableLabels(body);
  renderReconciliation(payload.invoices, payload.reconcile_candidates);
}

function openEditTransactionModal(tx) {
  document.getElementById('editTxId').value = tx.transaction_id;
  document.getElementById('editTxDate').value = tx.transaction_date;
  document.getElementById('editTxType').value = tx.transaction_type;
  const walletSel = document.getElementById('editTxWallet');
  walletSel.querySelectorAll('option[data-archived-temp="true"]').forEach((opt) => opt.remove());
  const txWalletId = tx.wallet_id !== null && tx.wallet_id !== undefined ? String(tx.wallet_id) : '';
  if (txWalletId && ![...walletSel.options].some((o) => o.value === txWalletId)) {
    const archivedWallet = appState.wallets.find((w) => String(w.wallet_id) === txWalletId);
    const opt = document.createElement('option');
    opt.value = txWalletId;
    opt.dataset.archivedTemp = 'true';
    opt.textContent = `${archivedWallet ? archivedWallet.name : (tx.wallet_name || `Ví #${txWalletId}`)} (Đã lưu trữ)`;
    walletSel.append(opt);
  }
  walletSel.value = txWalletId;
  document.getElementById('editTxAmount').value = tx.amount;
  document.getElementById('editTxCategory').value = tx.category_name || '';
  document.getElementById('editTxDesc').value = tx.description;
  const selectedIds = Array.isArray(tx.tags) ? tx.tags.map((t) => Number(t.tag_id)) : [];
  renderTagPicker('editTxTagsContainer', selectedIds);
  getModalInstance('editTransactionModal')?.show();
}

async function deleteTransaction(transactionId, triggerBtn = null) {
  const ok = await confirmAction('Bạn có chắc muốn xóa giao dịch này?', {
    title: 'Xóa giao dịch',
    confirmLabel: 'Xóa giao dịch',
  });
  if (!ok) return;
  await withButtonLoading(triggerBtn, 'Đang xóa...', async () => {
    try {
      await requestJson('api/transactions.php', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction_id: transactionId }),
      });
      setSuccess('Đã xóa giao dịch.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });
}

function renderReconciliation(invoices, candidates) {
  const body = document.getElementById('invoiceRows');
  body.replaceChildren();
  if (!invoices.length) {
    renderTableEmptyState(body, 6, 'bi-receipt-cutoff', 'Chưa có hóa đơn OCR nào', 'Bấm "Tải hóa đơn mới" để trích xuất tự động và đối soát với giao dịch chi.');
    return;
  }
  invoices.forEach((invoice) => {
    const row = body.insertRow();
    const vendorCell = row.insertCell();
    const vendor = document.createElement('div');
    vendor.className = 'fw-semibold';
    vendor.textContent = invoice.vendor_name;
    const date = document.createElement('small');
    date.className = 'text-secondary';
    date.textContent = invoice.invoice_date;
    vendorCell.append(vendor, date);

    const total = row.insertCell();
    total.className = 'text-end fw-semibold';
    total.textContent = formatVnd(invoice.total_amount);
    row.insertCell().textContent = `${(Number(invoice.similarity_score) * 100).toFixed(1)}%`;

    const selCell = row.insertCell();
    let select = null;
    if (invoice.status === 'Matched' && invoice.matched_tx_id !== null) {
      const matchedBox = document.createElement('div');
      matchedBox.className = 'matched-tx-summary';
      matchedBox.textContent = invoice.matched_tx_description
        ? `${invoice.matched_tx_date} · ${formatVnd(invoice.matched_tx_amount)} · ${invoice.matched_tx_description}`
        : `Đã khớp giao dịch #${invoice.matched_tx_id}`;
      selCell.append(matchedBox);
    } else {
      select = document.createElement('select');
      select.className = 'form-select form-select-sm';
      select.setAttribute('aria-label', `Chọn giao dịch khớp cho hóa đơn ${invoice.vendor_name}`);
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = 'Chọn giao dịch chi...';
      select.append(emptyOpt);
      let hasMatchedInCandidates = false;
      candidates.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.transaction_id;
        opt.textContent = `${c.transaction_date} · ${formatVnd(c.amount)} · ${c.description}`;
        if (String(c.transaction_id) === String(invoice.matched_tx_id)) {
          opt.selected = true;
          hasMatchedInCandidates = true;
        }
        select.append(opt);
      });
      if (invoice.matched_tx_id !== null && !hasMatchedInCandidates && invoice.matched_tx_description) {
        const currentOpt = document.createElement('option');
        currentOpt.value = invoice.matched_tx_id;
        currentOpt.textContent = `${invoice.matched_tx_date} · ${formatVnd(invoice.matched_tx_amount)} · ${invoice.matched_tx_description}`;
        currentOpt.selected = true;
        select.append(currentOpt);
      }
      selCell.append(select);
    }
    row.insertCell().append(statusBadge(invoice.status));

    const actCell = row.insertCell();
    actCell.className = 'text-end text-nowrap';
    if (invoice.has_file === false) {
      const noFileBtn = document.createElement('button');
      noFileBtn.type = 'button';
      noFileBtn.className = 'btn btn-sm btn-outline-secondary me-1';
      noFileBtn.disabled = true;
      noFileBtn.title = 'Tệp hóa đơn gốc không tồn tại trên máy chủ (dữ liệu mẫu)';
      noFileBtn.textContent = 'Không có tệp';
      actCell.append(noFileBtn);
    } else {
      const viewLink = document.createElement('a');
      viewLink.className = 'btn btn-sm btn-outline-secondary me-1';
      viewLink.href = `api/invoice_file.php?id=${encodeURIComponent(invoice.invoice_id)}`;
      viewLink.target = '_blank';
      viewLink.rel = 'noopener noreferrer';
      viewLink.textContent = 'Xem';
      actCell.append(viewLink);
    }

    if (invoice.status !== 'Matched' && select) {
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-sm btn-primary';
      saveBtn.textContent = 'Xác nhận';
      saveBtn.disabled = candidates.length === 0 && invoice.matched_tx_id === null;
      saveBtn.addEventListener('click', () => {
        if (!select.value) {
          setError('Vui lòng chọn giao dịch chi cần khớp trước khi xác nhận.');
          select.focus();
          return;
        }
        reconcileInvoice(invoice.invoice_id, Number(select.value), saveBtn);
      });
      actCell.append(saveBtn);
    }
    if (invoice.matched_tx_id !== null) {
      const unmatchBtn = document.createElement('button');
      unmatchBtn.type = 'button';
      unmatchBtn.className = 'btn btn-sm btn-outline-secondary ms-1';
      unmatchBtn.textContent = 'Bỏ khớp';
      unmatchBtn.addEventListener('click', () => reconcileInvoice(invoice.invoice_id, null, unmatchBtn));
      actCell.append(unmatchBtn);
    }
  });
  applyResponsiveTableLabels(body);
}

async function reconcileInvoice(invoiceId, transactionId, triggerBtn = null) {
  await withButtonLoading(triggerBtn, 'Đang lưu...', async () => {
    try {
      await requestJson('api/transactions.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reconcile', invoice_id: invoiceId, transaction_id: transactionId }),
      });
      setSuccess('Đã cập nhật trạng thái đối soát hóa đơn.');
      await loadTransactions();
    } catch (error) {
      setError(error.message);
    }
  });
}

function populateWalletSelects(wallets) {
  appState.wallets = wallets;
  const activeWallets = wallets.filter((w) => Number(w.is_active) !== 0);
  const targets = [
    { id: 'transactionWallet', includeEmpty: false },
    { id: 'editTxWallet', includeEmpty: true },
    { id: 'transferFrom', includeEmpty: false },
    { id: 'transferTo', includeEmpty: false },
  ];
  targets.forEach(({ id, includeEmpty }) => {
    const select = document.getElementById(id);
    if (!select) return;
    const prev = select.value;
    select.replaceChildren();
    if (includeEmpty) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '— Mặc định —';
      select.append(opt);
    }
    activeWallets.forEach((w) => {
      const opt = document.createElement('option');
      opt.value = w.wallet_id;
      opt.textContent = `${w.name} (${formatVnd(w.current_balance)})`;
      select.append(opt);
    });
    if (prev && [...select.options].some((o) => o.value === prev)) {
      select.value = prev;
    } else if (id === 'transferTo' && activeWallets.length > 1) {
      select.value = String(activeWallets[1].wallet_id);
    }
  });

  const fromSel = document.getElementById('transferFrom');
  const toSel = document.getElementById('transferTo');
  if (fromSel && toSel && activeWallets.length > 1 && fromSel.value === toSel.value) {
    const other = activeWallets.find((w) => String(w.wallet_id) !== fromSel.value);
    if (other) toSel.value = String(other.wallet_id);
  }
  const transferSubmit = document.querySelector('#transferForm button[type="submit"]');
  if (transferSubmit) {
    transferSubmit.disabled = activeWallets.length < 2;
    transferSubmit.title = activeWallets.length < 2 ? 'Cần tối thiểu 2 ví đang hoạt động để chuyển tiền nội bộ.' : '';
  }
}

function populateTagSelect(tags) {
  const select = document.getElementById('tagFilter');
  if (!select) return;
  const prev = select.value;
  select.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = 'Tất cả thẻ';
  select.append(allOpt);
  tags.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t.tag_id;
    opt.textContent = `#${t.name}`;
    select.append(opt);
  });
  if (prev && [...select.options].some((o) => o.value === prev)) {
    select.value = prev;
  }
}

function renderTagPicker(containerId, selectedIds = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const selectedSet = new Set(selectedIds.map((id) => Number(id)));
  container.replaceChildren();
  if (!appState.tags.length) {
    const hint = document.createElement('span');
    hint.className = 'small text-secondary';
    hint.textContent = 'Chưa có thẻ nào — bạn có thể tạo thẻ ở mục Ngân sách & Kế hoạch.';
    container.append(hint);
    return;
  }
  appState.tags.forEach((tag) => {
    const label = document.createElement('label');
    label.className = 'tag-picker-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = String(tag.tag_id);
    cb.checked = selectedSet.has(Number(tag.tag_id));
    const text = document.createElement('span');
    text.textContent = `#${tag.name}`;
    label.append(cb, text);
    container.append(label);
  });
}

function getSelectedTagIds(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return [];
  return Array.from(container.querySelectorAll('input[type="checkbox"]:checked'))
    .map((input) => Number(input.value))
    .filter((id) => Number.isInteger(id) && id > 0);
}

function populateCategorySelects(categories) {
  appState.categories = categories;
  const datalist = document.getElementById('categoryDatalist');
  datalist.replaceChildren();
  categories.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.name;
    datalist.append(opt);
  });

  const budgetSel = document.getElementById('budgetCategory');
  const recSel = document.getElementById('recurringCategory');
  const simSel = document.getElementById('simulationCategory');
  [budgetSel, recSel, simSel].forEach((sel) => sel.replaceChildren());

  const recEmpty = document.createElement('option');
  recEmpty.value = '';
  recEmpty.textContent = 'Danh mục (tùy chọn)';
  recSel.append(recEmpty);

  categories.filter((c) => c.category_type !== 'Thu').forEach((c) => {
    const o1 = document.createElement('option');
    o1.value = c.category_id;
    o1.textContent = c.name;
    budgetSel.append(o1);

    const o2 = document.createElement('option');
    o2.value = c.category_id;
    o2.textContent = c.name;
    recSel.append(o2);

    const o3 = document.createElement('option');
    o3.value = c.name;
    o3.textContent = c.name;
    simSel.append(o3);
  });
}

async function loadPlanningResources() {
  const [walletsRes, catsRes, budgetsRes, recRes, goalsRes, tagsRes] = await Promise.all([
    requestJson('api/resources.php?resource=wallets'),
    requestJson('api/resources.php?resource=categories'),
    requestJson('api/resources.php?resource=budgets'),
    requestJson('api/resources.php?resource=recurring'),
    requestJson('api/resources.php?resource=goals'),
    requestJson('api/resources.php?resource=tags'),
  ]);

  populateWalletSelects(walletsRes.wallets);
  populateCategorySelects(catsRes.categories);
  appState.tags = tagsRes.tags || [];
  populateTagSelect(appState.tags);
  renderTagPicker('addTxTagsContainer', getSelectedTagIds('addTxTagsContainer'));

  const walletTypeMeta = {
    cash: { label: 'Tiền mặt', icon: 'bi-cash-stack' },
    bank: { label: 'Ngân hàng', icon: 'bi-bank' },
    ewallet: { label: 'Ví điện tử', icon: 'bi-phone' },
    other: { label: 'Khác', icon: 'bi-wallet2' },
  };
  const walletGrid = document.getElementById('walletCardsGrid');
  walletGrid.replaceChildren();
  if (!walletsRes.wallets.length) {
    const emptyCol = document.createElement('div');
    emptyCol.className = 'wallet-grid-empty';
    emptyCol.append(createEmptyStateNode('bi-wallet2', 'Chưa có ví nào', 'Tạo ví Tiền mặt, Ngân hàng hoặc Ví điện tử ở biểu mẫu bên dưới để bắt đầu theo dõi số dư.', false));
    walletGrid.append(emptyCol);
  }
  walletsRes.wallets.forEach((w) => {
    const isArchived = Number(w.is_active) === 0;
    const col = document.createElement('div');
    col.className = 'wallet-grid-item';
    const card = document.createElement('div');
    card.className = `wallet-card ${w.wallet_type || 'other'}${isArchived ? ' is-archived' : ''} h-100`;

    const top = document.createElement('div');
    top.className = 'd-flex justify-content-between align-items-start gap-2';
    const titleWrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'fw-bold';
    title.textContent = w.name;
    const typeSub = document.createElement('small');
    typeSub.className = 'text-secondary d-block';
    const meta = walletTypeMeta[w.wallet_type] || walletTypeMeta.other;
    typeSub.textContent = isArchived ? `${meta.label} • Đã lưu trữ` : meta.label;
    titleWrap.append(title, typeSub);

    const btnGroup = document.createElement('div');
    btnGroup.className = 'd-flex gap-1 flex-shrink-0';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-sm btn-outline-primary';
    editBtn.textContent = 'Sửa';
    editBtn.addEventListener('click', () => openEditResourceModal('wallets', w));
    btnGroup.append(editBtn);

    if (isArchived) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-sm btn-outline-success';
      restoreBtn.textContent = 'Khôi phục';
      restoreBtn.addEventListener('click', () => restoreWallet(w, restoreBtn));
      btnGroup.append(restoreBtn);
    } else {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-outline-danger';
      delBtn.textContent = 'Xóa';
      delBtn.addEventListener('click', () => deletePlanningItem('wallets', w.wallet_id, `Xóa hoặc lưu trữ ví "${w.name}"? (Ví đã có giao dịch sẽ được chuyển sang trạng thái lưu trữ để bảo toàn lịch sử.)`, delBtn));
      btnGroup.append(delBtn);
    }
    top.append(titleWrap, btnGroup);

    const balWrap = document.createElement('div');
    const bal = document.createElement('div');
    bal.className = 'fs-5 fw-bold';
    bal.textContent = formatVnd(w.current_balance);
    const open = document.createElement('small');
    open.className = 'text-secondary';
    open.textContent = `Số dư đầu kỳ: ${formatVnd(w.opening_balance)}`;
    balWrap.append(bal, open);

    card.append(top, balWrap);
    col.append(card);
    walletGrid.append(col);
  });

  const catBody = document.getElementById('userCategoryRows');
  catBody.replaceChildren();
  if (!catsRes.categories.length) {
    renderTableEmptyState(catBody, 4, 'bi-tags', 'Chưa có danh mục', 'Thêm danh mục cá nhân để phân loại giao dịch chính xác hơn.');
  } else {
    catsRes.categories.forEach((c) => {
      const row = catBody.insertRow();
      row.insertCell().textContent = c.name;
      row.insertCell().textContent = c.category_type;
      const scope = row.insertCell();
      const badge = document.createElement('span');
      badge.className = `status-badge ${Number(c.is_custom) ? 'status-info' : 'status-neutral'}`;
      badge.textContent = Number(c.is_custom) ? 'Cá nhân' : 'Chuẩn';
      scope.append(badge);
      const act = row.insertCell();
      act.className = 'text-end text-nowrap';
      if (Number(c.is_custom)) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn btn-sm btn-outline-primary me-1';
        edit.textContent = 'Sửa';
        edit.addEventListener('click', () => openEditResourceModal('categories', c));
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-sm btn-outline-danger';
        del.textContent = 'Xóa';
        del.addEventListener('click', () => deletePlanningItem('categories', c.category_id, `Xóa danh mục "${c.name}"?`, del));
        act.append(edit, del);
      }
    });
    applyResponsiveTableLabels(catBody);
  }

  const budgetBody = document.getElementById('budgetRows');
  budgetBody.replaceChildren();
  if (!budgetsRes.budgets.length) {
    renderTableEmptyState(budgetBody, 4, 'bi-sliders', 'Chưa có hạn mức ngân sách', 'Đặt hạn mức tháng cho từng danh mục để hệ thống cảnh báo khi sắp vượt chi.');
  } else {
    budgetsRes.budgets.forEach((b) => {
      const row = budgetBody.insertRow();
      row.insertCell().textContent = b.month_year;
      row.insertCell().textContent = b.category_name;
      const lim = row.insertCell();
      lim.className = 'text-end fw-semibold';
      lim.textContent = formatVnd(b.limit_amount);
      const act = row.insertCell();
      act.className = 'text-end text-nowrap';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-sm btn-outline-primary me-1';
      edit.textContent = 'Sửa';
      edit.addEventListener('click', () => openEditResourceModal('budgets', b));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('budgets', b.budget_id, 'Xóa hạn mức ngân sách này?', del));
      act.append(edit, del);
    });
    applyResponsiveTableLabels(budgetBody);
  }

  const freqLabels = { weekly: 'Hàng tuần', monthly: 'Hàng tháng', quarterly: 'Hàng quý', yearly: 'Hàng năm' };
  const recBody = document.getElementById('recurringRows');
  recBody.replaceChildren();
  if (!recRes.recurring.length) {
    renderTableEmptyState(recBody, 5, 'bi-calendar-event', 'Chưa có khoản chi định kỳ', 'Khai báo tiền nhà, điện nước hoặc gói cước để mô hình dự báo cố định chính xác.');
  } else {
    recRes.recurring.forEach((r) => {
      const row = recBody.insertRow();
      const nameCell = row.insertCell();
      const titleEl = document.createElement('div');
      titleEl.className = 'fw-semibold';
      titleEl.textContent = r.name;
      nameCell.append(titleEl);
      if (!Number(r.is_active) || r.end_date) {
        const metaEl = document.createElement('small');
        metaEl.className = 'text-secondary d-block';
        const parts = [];
        if (!Number(r.is_active)) parts.push('Tạm dừng');
        if (r.end_date) parts.push(`Đến ${r.end_date}`);
        metaEl.textContent = parts.join(' • ');
        nameCell.append(metaEl);
      }
      row.insertCell().textContent = freqLabels[r.frequency] || r.frequency;
      row.insertCell().textContent = r.next_run_date;
      const amt = row.insertCell();
      amt.className = 'text-end fw-semibold';
      amt.textContent = formatVnd(r.amount);
      const act = row.insertCell();
      act.className = 'text-end text-nowrap';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-sm btn-outline-primary me-1';
      edit.textContent = 'Sửa';
      edit.addEventListener('click', () => openEditResourceModal('recurring', r));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('recurring', r.rule_id, `Xóa khoản định kỳ "${r.name}"?`, del));
      act.append(edit, del);
    });
    applyResponsiveTableLabels(recBody);
  }

  const goalBody = document.getElementById('goalRows');
  goalBody.replaceChildren();
  if (!goalsRes.goals.length) {
    renderTableEmptyState(goalBody, 5, 'bi-piggy-bank', 'Chưa có mục tiêu tiết kiệm', 'Tạo mục tiêu tích lũy để theo dõi tiến độ hoàn thành hàng tháng.');
  } else {
    goalsRes.goals.forEach((g) => {
      const row = goalBody.insertRow();
      const nameCell = row.insertCell();
      const titleEl = document.createElement('div');
      titleEl.className = 'fw-semibold';
      titleEl.textContent = g.name;
      nameCell.append(titleEl);
      if (g.target_date) {
        const sub = document.createElement('small');
        sub.className = 'text-secondary d-block';
        sub.textContent = `Hạn: ${g.target_date}`;
        nameCell.append(sub);
      }
      const pct = g.target_amount > 0 ? Math.min(100, Math.round(Number(g.saved_amount) / Number(g.target_amount) * 100)) : 0;
      const progCell = row.insertCell();
      const progBox = document.createElement('div');
      progBox.className = 'goal-progress-cell';
      const barWrap = document.createElement('div');
      barWrap.className = 'progress progress-thin';
      const bar = document.createElement('div');
      bar.className = 'progress-bar bg-success';
      bar.style.width = `${pct}%`;
      barWrap.append(bar);
      const pctText = document.createElement('small');
      pctText.className = 'text-secondary';
      pctText.textContent = `${pct}%`;
      progBox.append(barWrap, pctText);
      progCell.append(progBox);
      const amt = row.insertCell();
      amt.className = 'text-end small';
      amt.textContent = `${formatVnd(g.saved_amount)} / ${formatVnd(g.target_amount)}`;
      row.insertCell().append(statusBadge(g.status));
      const act = row.insertCell();
      act.className = 'text-end text-nowrap';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-sm btn-outline-primary me-1';
      edit.textContent = 'Sửa';
      edit.addEventListener('click', () => openEditResourceModal('goals', g));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('goals', g.goal_id, `Xóa mục tiêu "${g.name}"?`, del));
      act.append(edit, del);
    });
    applyResponsiveTableLabels(goalBody);
  }

  const tagList = document.getElementById('tagList');
  tagList.replaceChildren();
  if (!tagsRes.tags.length) {
    tagList.append(createEmptyStateNode('bi-hash', 'Chưa có thẻ (tag) nào', 'Thêm tag ngắn như #cuoituan hoặc #congtac để gom nhóm chi tiêu.', true));
  } else {
    tagsRes.tags.forEach((t) => {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      const label = document.createElement('span');
      label.textContent = `#${t.name}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-close tag-chip-close';
      btn.setAttribute('aria-label', `Xóa tag ${t.name}`);
      btn.addEventListener('click', () => deletePlanningItem('tags', t.tag_id, `Xóa tag "${t.name}"?`));
      chip.append(label, btn);
      tagList.append(chip);
    });
  }
}

function createModalField({ id, name, label, type = 'text', value = '', required = false, min, max, maxLength, options, colClass = 'col-12', checked = false }) {
  const wrap = document.createElement('div');
  wrap.className = colClass;
  if (type === 'checkbox') {
    const checkWrap = document.createElement('div');
    checkWrap.className = 'form-check mt-2';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'form-check-input';
    input.id = id;
    input.name = name;
    input.checked = Boolean(checked);
    const lbl = document.createElement('label');
    lbl.className = 'form-check-label small';
    lbl.htmlFor = id;
    lbl.textContent = label;
    checkWrap.append(input, lbl);
    wrap.append(checkWrap);
    return wrap;
  }
  const lbl = document.createElement('label');
  lbl.className = 'form-label';
  lbl.htmlFor = id;
  lbl.textContent = label;
  wrap.append(lbl);

  let control;
  if (type === 'select') {
    control = document.createElement('select');
    control.className = 'form-select';
    (options || []).forEach((optItem) => {
      const opt = document.createElement('option');
      opt.value = String(optItem.value);
      opt.textContent = optItem.label;
      if (String(optItem.value) === String(value ?? '')) opt.selected = true;
      control.append(opt);
    });
  } else {
    control = document.createElement('input');
    control.type = type;
    control.className = 'form-control';
    control.value = value ?? '';
    if (min !== undefined) control.min = String(min);
    if (max !== undefined) control.max = String(max);
    if (maxLength !== undefined) control.maxLength = maxLength;
  }
  control.id = id;
  control.name = name;
  if (required) control.required = true;
  wrap.append(control);
  return wrap;
}

function openEditResourceModal(resource, item) {
  const fieldsBox = document.getElementById('editResourceFields');
  const titleEl = document.getElementById('editResourceTitle');
  if (!fieldsBox || !titleEl) return;
  fieldsBox.replaceChildren();

  const idKeyMap = {
    wallets: 'wallet_id',
    categories: 'category_id',
    budgets: 'budget_id',
    recurring: 'rule_id',
    goals: 'goal_id',
  };
  appState.editingResource = { resource, id: Number(item[idKeyMap[resource]]) };

  const expenseCategories = appState.categories
    .filter((c) => c.category_type !== 'Thu')
    .map((c) => ({ value: c.category_id, label: c.name }));

  if (resource === 'wallets') {
    titleEl.textContent = 'Chỉnh sửa ví / tài khoản';
    fieldsBox.append(
      createModalField({ id: 'erWalletName', name: 'name', label: 'Tên ví', value: item.name, required: true, maxLength: 100 }),
      createModalField({
        id: 'erWalletType', name: 'wallet_type', label: 'Loại ví', type: 'select', value: item.wallet_type, colClass: 'col-12 col-sm-6',
        options: [
          { value: 'cash', label: 'Tiền mặt' },
          { value: 'bank', label: 'Ngân hàng' },
          { value: 'ewallet', label: 'Ví điện tử' },
          { value: 'other', label: 'Khác' },
        ],
      }),
      createModalField({ id: 'erWalletOpen', name: 'opening_balance', label: 'Số dư đầu kỳ (đ)', type: 'number', value: item.opening_balance, min: 0, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erWalletActive', name: 'is_active', label: 'Đang hoạt động (bỏ chọn để lưu trữ)', type: 'checkbox', checked: Number(item.is_active) !== 0 })
    );
  } else if (resource === 'categories') {
    titleEl.textContent = 'Chỉnh sửa danh mục cá nhân';
    fieldsBox.append(
      createModalField({ id: 'erCatName', name: 'name', label: 'Tên danh mục', value: item.name, required: true, maxLength: 100 }),
      createModalField({
        id: 'erCatType', name: 'category_type', label: 'Loại danh mục', type: 'select', value: item.category_type,
        options: [
          { value: 'Chi', label: 'Chi' },
          { value: 'Thu', label: 'Thu' },
          { value: 'Chung', label: 'Chung' },
        ],
      })
    );
  } else if (resource === 'budgets') {
    titleEl.textContent = 'Chỉnh sửa ngân sách tháng';
    fieldsBox.append(
      createModalField({ id: 'erBudgetCat', name: 'category_id', label: 'Danh mục', type: 'select', value: item.category_id, required: true, options: expenseCategories }),
      createModalField({ id: 'erBudgetMonth', name: 'month_year', label: 'Tháng áp dụng', type: 'month', value: item.month_year, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erBudgetLimit', name: 'limit_amount', label: 'Hạn mức (đ)', type: 'number', value: item.limit_amount, min: 0, required: true, colClass: 'col-12 col-sm-6' })
    );
  } else if (resource === 'recurring') {
    titleEl.textContent = 'Chỉnh sửa khoản chi định kỳ';
    fieldsBox.append(
      createModalField({ id: 'erRecName', name: 'name', label: 'Tên khoản chi', value: item.name, required: true, maxLength: 120 }),
      createModalField({
        id: 'erRecCat', name: 'category_id', label: 'Danh mục', type: 'select', value: item.category_id || '', colClass: 'col-12 col-sm-6',
        options: [{ value: '', label: 'Không chọn' }, ...expenseCategories],
      }),
      createModalField({ id: 'erRecAmt', name: 'amount', label: 'Số tiền (đ)', type: 'number', value: item.amount, min: 1, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({
        id: 'erRecFreq', name: 'frequency', label: 'Chu kỳ', type: 'select', value: item.frequency, colClass: 'col-12 col-sm-6',
        options: [
          { value: 'weekly', label: 'Hàng tuần' },
          { value: 'monthly', label: 'Hàng tháng' },
          { value: 'quarterly', label: 'Hàng quý' },
          { value: 'yearly', label: 'Hàng năm' },
        ],
      }),
      createModalField({ id: 'erRecNext', name: 'next_run_date', label: 'Ngày kỳ tới', type: 'date', value: item.next_run_date, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erRecEnd', name: 'end_date', label: 'Ngày kết thúc (tùy chọn)', type: 'date', value: item.end_date || '', colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erRecActive', name: 'is_active', label: 'Đang áp dụng vào dự báo', type: 'checkbox', checked: Number(item.is_active) !== 0 })
    );
  } else if (resource === 'goals') {
    titleEl.textContent = 'Cập nhật mục tiêu tiết kiệm';
    fieldsBox.append(
      createModalField({ id: 'erGoalName', name: 'name', label: 'Tên mục tiêu', value: item.name, required: true, maxLength: 120 }),
      createModalField({ id: 'erGoalTarget', name: 'target_amount', label: 'Mục tiêu (đ)', type: 'number', value: item.target_amount, min: 1, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erGoalSaved', name: 'saved_amount', label: 'Đã tích lũy (đ)', type: 'number', value: item.saved_amount, min: 0, required: true, colClass: 'col-12 col-sm-6' }),
      createModalField({ id: 'erGoalDate', name: 'target_date', label: 'Hạn mục tiêu (tùy chọn)', type: 'date', value: item.target_date || '', colClass: 'col-12 col-sm-6' }),
      createModalField({
        id: 'erGoalStatus', name: 'status', label: 'Trạng thái', type: 'select', value: item.status || 'active', colClass: 'col-12 col-sm-6',
        options: [
          { value: 'active', label: 'Đang thực hiện' },
          { value: 'paused', label: 'Tạm dừng' },
          { value: 'completed', label: 'Hoàn thành' },
        ],
      })
    );
  }

  getModalInstance('editResourceModal')?.show();
}

async function restoreWallet(wallet, triggerBtn = null) {
  await withButtonLoading(triggerBtn, 'Đang khôi phục...', async () => {
    try {
      await requestJson('api/resources.php?resource=wallets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: Number(wallet.wallet_id),
          name: wallet.name,
          wallet_type: wallet.wallet_type,
          opening_balance: Number(wallet.opening_balance),
          is_active: true,
        }),
      });
      setSuccess(`Đã khôi phục ví "${wallet.name}".`);
      await refreshAfterPlanningChange('wallets');
    } catch (error) {
      setError(error.message);
    }
  });
}

async function refreshAfterPlanningChange(resource) {
  try {
    if (resource === 'goals') {
      await loadPlanningResources();
    } else if (resource === 'tags' || resource === 'categories') {
      await Promise.all([loadPlanningResources(), loadTransactions()]);
    } else if (resource === 'wallets') {
      await Promise.all([loadPlanningResources(), loadDashboard()]);
    } else if (resource === 'recurring') {
      await Promise.all([loadPlanningResources(), loadForecast()]);
    } else if (resource === 'budgets') {
      await Promise.all([loadPlanningResources(), loadDashboard(), loadForecast()]);
    } else {
      await refreshUserWorkspace();
    }
  } catch (error) {
    setError(error.message);
  }
}

async function deletePlanningItem(resource, id, confirmText, triggerBtn = null) {
  const ok = await confirmAction(confirmText, {
    title: 'Xác nhận xóa',
    confirmLabel: 'Xác nhận',
  });
  if (!ok) return;
  await withButtonLoading(triggerBtn, 'Đang xóa...', async () => {
    try {
      const payload = await requestJson(`api/resources.php?resource=${encodeURIComponent(resource)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      setSuccess(payload.message || 'Đã xóa mục đã chọn.');
      await refreshAfterPlanningChange(resource);
    } catch (error) {
      setError(error.message);
    }
  });
}

async function refreshUserWorkspace() {
  updateExportLinks();
  renderTableSkeleton('transactionRows', 7, 3);
  renderTableSkeleton('invoiceRows', 6, 2);
  renderTableSkeleton('forecastRows', 7, 3);
  renderTableSkeleton('anomalyRows', 5, 2);
  try {
    await Promise.all([
      loadDashboard(),
      loadForecast(),
      loadTransactions(),
      loadPlanningResources(),
      loadAnomalies(),
    ]);
    setError('');
  } catch (error) {
    setError(error.message, true);
  }
}

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const activeUploadPreviewUrls = new Map();

function renderUploadPreview(input) {
  if (!input) return;
  const preview = document.getElementById(`${input.id}Preview`);
  if (!preview) return;

  const prevUrl = activeUploadPreviewUrls.get(input.id);
  if (prevUrl) {
    URL.revokeObjectURL(prevUrl);
    activeUploadPreviewUrls.delete(input.id);
  }

  const file = input.files && input.files[0];
  const zone = input.closest('.upload-dropzone');
  preview.replaceChildren();
  if (!file) {
    preview.hidden = true;
    if (zone) zone.classList.remove('has-file');
    return;
  }
  if (zone) zone.classList.add('has-file');

  if (file.type && file.type.startsWith('image/')) {
    const img = document.createElement('img');
    const url = URL.createObjectURL(file);
    activeUploadPreviewUrls.set(input.id, url);
    img.src = url;
    img.alt = file.name;
    img.className = 'upload-preview-thumb';
    preview.append(img);
  } else {
    const iconBox = document.createElement('div');
    iconBox.className = 'upload-preview-icon';
    const icon = document.createElement('i');
    icon.className = file.name.toLowerCase().endsWith('.pdf') ? 'bi bi-file-earmark-pdf' : 'bi bi-file-earmark-text';
    icon.setAttribute('aria-hidden', 'true');
    iconBox.append(icon);
    preview.append(iconBox);
  }

  const meta = document.createElement('div');
  meta.className = 'upload-preview-meta';
  const nameEl = document.createElement('div');
  nameEl.className = 'upload-preview-name';
  nameEl.textContent = file.name;
  const sizeEl = document.createElement('div');
  sizeEl.className = 'upload-preview-size';
  sizeEl.textContent = `${formatFileSize(file.size)}${file.type ? ` • ${file.type}` : ''}`;
  meta.append(nameEl, sizeEl);

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn btn-sm btn-outline-secondary';
  clearBtn.textContent = 'Bỏ chọn';
  clearBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    input.value = '';
    renderUploadPreview(input);
  });

  preview.append(meta, clearBtn);
  preview.hidden = false;
}

function initUploadDropzones() {
  document.querySelectorAll('.upload-dropzone[data-upload-for]').forEach((zone) => {
    const input = document.getElementById(zone.dataset.uploadFor);
    if (!input) return;

    input.addEventListener('change', () => renderUploadPreview(input));

    const form = input.closest('form');
    if (form) {
      form.addEventListener('reset', () => {
        setTimeout(() => renderUploadPreview(input), 0);
      });
    }

    ['dragenter', 'dragover'].forEach((evtName) => {
      zone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evtName) => {
      zone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.remove('is-dragover');
      });
    });

    zone.addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) {
        try {
          const dt = new DataTransfer();
          dt.items.add(files[0]);
          input.files = dt.files;
          renderUploadPreview(input);
        } catch (_err) {
          // Fallback if DataTransfer is restricted
        }
      }
    });
  });
}

async function submitUpload(form, endpoint, resultId, label) {
  const result = document.getElementById(resultId);
  const submitBtn = form.querySelector('button[type="submit"]');
  setButtonLoading(submitBtn, true, 'Đang xử lý...');
  result.textContent = 'Đang tải và xử lý...';
  result.className = 'small mt-3 text-secondary';
  try {
    const payload = await requestJson(endpoint, { method: 'POST', body: new FormData(form) });
    const details = payload.imported !== undefined
      ? `Đã nhập ${payload.imported} giao dịch${payload.skipped ? `, bỏ qua ${payload.skipped} dòng` : ''}.`
      : `Đã xử lý hóa đơn: ${payload.status === 'Matched' ? 'đã khớp' : (payload.status === 'Pending' ? 'chờ duyệt' : 'chưa khớp')}.`;
    result.textContent = [details, ...(payload.warnings || [])].join(' ');
    result.className = 'small mt-3 text-success fw-medium';
    form.reset();
    await refreshUserWorkspace();
  } catch (error) {
    result.textContent = `${label}: ${error.message}`;
    result.className = 'small mt-3 text-danger fw-medium';
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/* ==================== ADMIN CONSOLE ==================== */

const METRIC_LABELS = {
  algorithm: 'Thuật toán',
  status: 'Trạng thái',
  folds: 'Số fold CV',
  raw_sample_count: 'Tổng mẫu thô',
  sample_count: 'Mẫu duy nhất',
  class_count: 'Số danh mục',
  accuracy: 'Độ chính xác',
  macro_f1: 'Macro F1',
  f1: 'F1',
  series_count: 'Số chuỗi lịch sử',
  evaluations: 'Số điểm backtest',
  mae: 'MAE',
  rmse: 'RMSE',
  mape: 'MAPE',
  confirmed: 'Báo đúng',
  false_positive: 'Báo sai',
  pending: 'Chờ phản hồi',
  evaluated_count: 'Đã đánh giá',
  precision: 'Độ chuẩn (Precision)',
};

const METRIC_STATUS_LABELS = {
  evaluated: 'Đã đánh giá',
  insufficient_data: 'Thiếu dữ liệu',
  insufficient_feedback: 'Thiếu phản hồi',
};

function parseJsonSafe(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatMetricValue(key, val) {
  if (key === 'status' && METRIC_STATUS_LABELS[val]) return METRIC_STATUS_LABELS[val];
  if (['accuracy', 'macro_f1', 'f1', 'precision', 'mape'].includes(key) && typeof val === 'number') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (['mae', 'rmse'].includes(key) && typeof val === 'number' && val >= 100) {
    return formatVnd(val);
  }
  return String(val);
}

function formatMetricsSummary(raw) {
  const obj = parseJsonSafe(raw);
  if (!obj || Array.isArray(obj)) return String(raw || '—');
  const priorityKeys = ['status', 'accuracy', 'macro_f1', 'f1', 'precision', 'mae', 'rmse', 'mape', 'sample_count', 'evaluations', 'evaluated_count'];
  const parts = [];
  priorityKeys.forEach((key) => {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      parts.push(`${METRIC_LABELS[key] || key}: ${formatMetricValue(key, obj[key])}`);
    }
  });
  if (!parts.length) {
    Object.entries(obj).forEach(([key, val]) => {
      if (key === 'limitation' || val === null || val === '') return;
      parts.push(`${METRIC_LABELS[key] || key}: ${formatMetricValue(key, val)}`);
    });
  }
  return parts.length ? parts.join(' • ') : '—';
}

function formatAuditDetails(raw) {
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
  };
  return entries.map(([k, v]) => {
    const label = labels[k] || k;
    if (k === 'amount' && Number.isFinite(Number(v))) return `${label}: ${formatVnd(v)}`;
    if (typeof v === 'boolean') return `${label}: ${v ? 'Có' : 'Không'}`;
    return `${label}: ${v}`;
  }).join(' • ');
}

function resetAdminCategoryForm() {
  const form = document.getElementById('adminCategoryForm');
  const idInput = document.getElementById('adminCatId');
  const hint = document.getElementById('adminCatModeHint');
  const submitBtn = document.getElementById('adminCatSubmitBtn');
  if (idInput) idInput.value = '';
  if (form) form.reset();
  if (hint) {
    hint.textContent = '';
    hint.classList.add('d-none');
  }
  if (submitBtn) submitBtn.textContent = 'Lưu danh mục';
}

async function loadAdminSummary() {
  const payload = await requestJson('api/admin.php?action=summary');
  const s = payload.summary;
  document.getElementById('adminKpiUsers').textContent = s.users;
  document.getElementById('adminKpiActive').textContent = s.active_users;
  document.getElementById('adminKpiTx30d').textContent = s.transactions_30d;
  document.getElementById('adminKpiAnom').textContent = s.pending_anomalies;
  document.getElementById('adminKpiErrors').textContent = s.import_errors;
  document.getElementById('adminKpiLabels').textContent = s.system_labels;

  const catBody = document.getElementById('adminCategoryTotalsRows');
  catBody.replaceChildren();
  if (!s.category_totals.length) {
    renderTableEmptyState(catBody, 3, 'bi-pie-chart', 'Chưa có thống kê danh mục', 'Dữ liệu tổng hợp ẩn danh sẽ hiển thị khi có giao dịch.');
  } else {
    s.category_totals.forEach((rowData) => {
      const row = catBody.insertRow();
      row.insertCell().textContent = rowData.name;
      const cnt = row.insertCell();
      cnt.className = 'text-end';
      cnt.textContent = rowData.tx_count;
      const tot = row.insertCell();
      tot.className = 'text-end fw-semibold';
      tot.textContent = formatVnd(rowData.total);
    });
    applyResponsiveTableLabels(catBody);
  }

  const modelBody = document.getElementById('adminModelRows');
  modelBody.replaceChildren();
  if (!s.models.length) {
    renderTableEmptyState(modelBody, 4, 'bi-cpu', 'Chưa có phiên bản mô hình ML', 'Vào mục Mô hình ML & Nhãn để chạy đánh giá đầu tiên.');
  } else {
    s.models.forEach((m) => {
      const row = modelBody.insertRow();
      row.insertCell().textContent = m.model_type;
      row.insertCell().textContent = m.version;
      row.insertCell().append(statusBadge(m.status));
      const met = row.insertCell();
      met.className = 'small';
      met.textContent = formatMetricsSummary(m.metrics);
    });
    applyResponsiveTableLabels(modelBody);
  }
}

async function loadAdminUsers() {
  const payload = await requestJson('api/admin.php?action=users');
  const body = document.getElementById('adminUsersRows');
  body.replaceChildren();
  if (!payload.users.length) {
    renderTableEmptyState(body, 7, 'bi-people', 'Chưa có tài khoản nào', 'Tạo tài khoản mới ở biểu mẫu bên trên.');
    return;
  }
  payload.users.forEach((u) => {
    const row = body.insertRow();
    const isSelf = appState.user && Number(u.user_id) === Number(appState.user.id);
    row.insertCell().textContent = u.user_id;
    row.insertCell().textContent = u.full_name;
    row.insertCell().textContent = u.email;

    const roleCell = row.insertCell();
    const roleSelect = document.createElement('select');
    roleSelect.className = 'form-select form-select-sm role-select-compact';
    roleSelect.setAttribute('aria-label', `Vai trò của ${u.full_name}`);
    ['user', 'admin'].forEach((r) => {
      const opt = document.createElement('option');
      opt.value = r;
      opt.textContent = r;
      if (u.role === r) opt.selected = true;
      roleSelect.append(opt);
    });
    roleSelect.disabled = isSelf;
    roleSelect.addEventListener('change', () => updateAdminUser(u.user_id, roleSelect.value, Boolean(Number(u.is_active)), roleSelect));
    roleCell.append(roleSelect);

    row.insertCell().append(statusBadge(Number(u.is_active) ? 'active' : 'inactive'));
    row.insertCell().textContent = u.last_login_at || 'Chưa đăng nhập';

    const act = row.insertCell();
    act.className = 'text-end text-nowrap';
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = `btn btn-sm ${Number(u.is_active) ? 'btn-outline-warning' : 'btn-outline-success'} me-1`;
    toggleBtn.textContent = Number(u.is_active) ? 'Khóa' : 'Mở khóa';
    toggleBtn.disabled = isSelf;
    toggleBtn.addEventListener('click', () => updateAdminUser(u.user_id, u.role, !Number(u.is_active), toggleBtn));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.disabled = isSelf;
    delBtn.addEventListener('click', () => deleteAdminUser(u.user_id, u.email, delBtn));
    act.append(toggleBtn, delBtn);
  });
  applyResponsiveTableLabels(body);
}

async function updateAdminUser(userId, role, isActive, triggerEl = null) {
  const isButton = triggerEl && triggerEl.tagName === 'BUTTON';
  if (!isButton && triggerEl) triggerEl.disabled = true;
  const run = async () => {
    try {
      await requestJson('api/admin.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_user', user_id: userId, role, is_active: isActive }),
      });
      setSuccess('Đã cập nhật tài khoản.');
      await Promise.all([loadAdminUsers(), loadAdminSummary()]);
    } catch (error) {
      setError(error.message);
      await loadAdminUsers();
    }
  };
  if (isButton) {
    await withButtonLoading(triggerEl, 'Đang lưu...', run);
  } else {
    try {
      await run();
    } finally {
      if (triggerEl) triggerEl.disabled = false;
    }
  }
}

async function deleteAdminUser(userId, email, triggerBtn = null) {
  const ok = await confirmAction(`Bạn chắc chắn muốn xóa tài khoản ${email}? Toàn bộ dữ liệu liên quan sẽ bị xóa.`, {
    title: 'Xóa tài khoản',
    confirmLabel: 'Xóa tài khoản',
  });
  if (!ok) return;
  await withButtonLoading(triggerBtn, 'Đang xóa...', async () => {
    try {
      await requestJson('api/admin.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_user', user_id: userId }),
      });
      setSuccess('Đã xóa tài khoản.');
      await Promise.all([loadAdminUsers(), loadAdminSummary()]);
    } catch (error) {
      setError(error.message);
    }
  });
}

async function loadAdminCategories() {
  const payload = await requestJson('api/admin.php?action=categories');
  const body = document.getElementById('adminCategoriesRows');
  const labelCatSel = document.getElementById('adminLabelCategory');
  body.replaceChildren();
  labelCatSel.replaceChildren();
  if (!payload.categories.length) {
    renderTableEmptyState(body, 4, 'bi-tags', 'Chưa có danh mục chuẩn', 'Thêm danh mục chuẩn toàn hệ thống ở biểu mẫu bên trên.');
    return;
  }
  payload.categories.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.category_id;
    opt.textContent = `${c.name} (${c.category_type})`;
    labelCatSel.append(opt);

    const row = body.insertRow();
    row.insertCell().textContent = c.category_id;
    row.insertCell().textContent = c.name;
    row.insertCell().textContent = c.category_type;
    const act = row.insertCell();
    act.className = 'text-end text-nowrap';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-sm btn-outline-primary me-1';
    editBtn.textContent = 'Sửa';
    editBtn.addEventListener('click', () => {
      document.getElementById('adminCatId').value = c.category_id;
      document.getElementById('adminCatName').value = c.name;
      document.getElementById('adminCatType').value = c.category_type;
      const hint = document.getElementById('adminCatModeHint');
      if (hint) {
        hint.textContent = `Đang chỉnh sửa danh mục #${c.category_id} ("${c.name}") — bấm "Hủy sửa" để quay lại thêm mới.`;
        hint.classList.remove('d-none');
      }
      const submitBtn = document.getElementById('adminCatSubmitBtn');
      if (submitBtn) submitBtn.textContent = 'Cập nhật danh mục';
      document.getElementById('adminCatName').focus();
      document.getElementById('adminCategoryForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', async () => {
      const ok = await confirmAction(`Xóa danh mục chuẩn "${c.name}"?`, {
        title: 'Xóa danh mục chuẩn',
        confirmLabel: 'Xóa danh mục',
      });
      if (!ok) return;
      await withButtonLoading(delBtn, 'Đang xóa...', async () => {
        try {
          await requestJson('api/admin.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete_category', category_id: c.category_id }),
          });
          if (String(document.getElementById('adminCatId').value) === String(c.category_id)) {
            resetAdminCategoryForm();
          }
          setSuccess('Đã xóa danh mục chuẩn.');
          await loadAdminCategories();
        } catch (error) {
          setError(error.message);
        }
      });
    });
    act.append(editBtn, delBtn);
  });
  applyResponsiveTableLabels(body);
}

async function loadAdminLabels() {
  const payload = await requestJson('api/admin.php?action=labels');
  const body = document.getElementById('adminLabelsRows');
  body.replaceChildren();
  if (!payload.labels.length) {
    renderTableEmptyState(body, 5, 'bi-cpu', 'Chưa có nhãn huấn luyện chuẩn', 'Thêm mô tả mẫu gắn danh mục chuẩn để cải thiện mô hình phân loại.');
    return;
  }
  payload.labels.forEach((l) => {
    const row = body.insertRow();
    row.insertCell().textContent = l.label_id;
    row.insertCell().textContent = l.description;
    row.insertCell().textContent = l.category_name;
    row.insertCell().textContent = l.source;
    const act = row.insertCell();
    act.className = 'text-end';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', async () => {
      const ok = await confirmAction(`Xóa nhãn huấn luyện "${l.description}"?`, {
        title: 'Xóa nhãn huấn luyện',
        confirmLabel: 'Xóa nhãn',
      });
      if (!ok) return;
      await withButtonLoading(delBtn, 'Đang xóa...', async () => {
        try {
          await requestJson('api/admin.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete_label', label_id: l.label_id }),
          });
          setSuccess('Đã xóa nhãn chuẩn.');
          await Promise.all([loadAdminLabels(), loadAdminSummary()]);
        } catch (error) {
          setError(error.message);
        }
      });
    });
    act.append(delBtn);
  });
  applyResponsiveTableLabels(body);
}

async function loadAdminLogs() {
  const severity = document.getElementById('adminLogSeverity').value;
  const query = severity ? `&severity=${encodeURIComponent(severity)}` : '';
  const payload = await requestJson(`api/admin.php?action=logs&limit=50${query}`);

  const errBody = document.getElementById('adminErrorLogsRows');
  errBody.replaceChildren();
  if (!payload.errors.length) {
    renderTableEmptyState(errBody, 4, 'bi-check-circle', 'Không có nhật ký lỗi', 'Hệ thống không ghi nhận sự cố nào khớp bộ lọc hiện tại.');
  } else {
    payload.errors.forEach((e) => {
      const row = errBody.insertRow();
      row.insertCell().textContent = e.created_at;
      row.insertCell().textContent = e.severity;
      row.insertCell().textContent = e.source;
      row.insertCell().textContent = e.message;
    });
    applyResponsiveTableLabels(errBody);
  }

  const auditBody = document.getElementById('adminAuditLogsRows');
  auditBody.replaceChildren();
  if (!payload.audit.length) {
    renderTableEmptyState(auditBody, 6, 'bi-journal-text', 'Chưa có nhật ký kiểm toán', 'Lịch sử thao tác quan trọng của người dùng và quản trị viên sẽ hiện tại đây.');
  } else {
    payload.audit.forEach((a) => {
      const row = auditBody.insertRow();
      row.insertCell().textContent = a.created_at;
      row.insertCell().textContent = a.email || (a.user_id ? `#${a.user_id}` : 'Ẩn danh');
      row.insertCell().textContent = a.action;
      row.insertCell().textContent = `${a.entity_type}${a.entity_id ? ` #${a.entity_id}` : ''}`;
      row.insertCell().textContent = a.ip_address || '—';
      const det = row.insertCell();
      det.className = 'small text-secondary';
      det.textContent = formatAuditDetails(a.details);
    });
    applyResponsiveTableLabels(auditBody);
  }
}

async function retrainModel(modelType, triggerBtn = null) {
  const card = document.getElementById('adminRetrainCard');
  card.classList.remove('d-none');
  card.textContent = `Đang chạy đánh giá mô hình ${modelType} trên dữ liệu thực tế...`;
  await withButtonLoading(triggerBtn, 'Đang đánh giá...', async () => {
    try {
      const payload = await requestJson('api/admin.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retrain', model_type: modelType }),
      });
      card.replaceChildren();
      const heading = document.createElement('div');
      heading.className = 'fw-bold mb-2';
      heading.textContent = `Kết quả đánh giá ${modelType} — phiên bản ${payload.version}`;
      card.append(heading);

      const grid = document.createElement('div');
      grid.className = 'd-flex flex-wrap gap-2';
      Object.entries(payload.metrics || {}).forEach(([key, val]) => {
        if (key === 'limitation' || val === null || val === '') return;
        const pill = document.createElement('span');
        pill.className = 'status-badge status-neutral';
        pill.textContent = `${METRIC_LABELS[key] || key}: ${formatMetricValue(key, val)}`;
        grid.append(pill);
      });
      card.append(grid);
      if (payload.metrics && payload.metrics.limitation) {
        const lim = document.createElement('div');
        lim.className = 'small text-secondary mt-2';
        lim.textContent = `Giới hạn: ${payload.metrics.limitation}`;
        card.append(lim);
      }
      setSuccess(`Đã hoàn tất đánh giá mô hình ${modelType} (${payload.version}).`);
      await loadAdminSummary();
    } catch (error) {
      card.textContent = `Lỗi: ${error.message}`;
      setError(error.message);
    }
  });
}

async function refreshAdminConsole() {
  const refreshBtn = document.getElementById('refreshAdminBtn');
  setButtonLoading(refreshBtn, true, 'Đang làm mới...');
  renderTableSkeleton('adminCategoryTotalsRows', 3, 2);
  renderTableSkeleton('adminModelRows', 4, 2);
  renderTableSkeleton('adminUsersRows', 7, 3);
  renderTableSkeleton('adminAuditLogsRows', 6, 3);
  try {
    await Promise.all([
      loadAdminSummary(),
      loadAdminUsers(),
      loadAdminCategories(),
      loadAdminLabels(),
      loadAdminLogs(),
    ]);
    setError('');
  } catch (error) {
    setError(error.message, true);
  } finally {
    setButtonLoading(refreshBtn, false);
  }
}

/* ==================== APP ENTRY & EVENT BINDING ==================== */

async function showApp(payload) {
  appState.user = payload.user;
  appState.permissions = payload.permissions || [];
  if (payload.csrf_token) appState.csrfToken = payload.csrf_token;

  document.getElementById('authPanel').hidden = true;
  document.getElementById('appPanel').hidden = false;
  requestAnimationFrame(() => syncTopbarHeightVar());
  document.getElementById('currentUserName').textContent = appState.user.name;
  document.getElementById('currentUserEmail').textContent = appState.user.email;
  document.getElementById('userAvatar').textContent = initialsOf(appState.user.name);
  document.getElementById('profileFullName').value = appState.user.name;

  const isAdmin = appState.user.role === 'admin';
  document.getElementById('currentUserRole').textContent = isAdmin ? 'Admin' : 'User';
  document.getElementById('sidebarRoleSubtitle').textContent = isAdmin ? 'Quản trị hệ thống' : 'Tài chính cá nhân';

  document.getElementById('adminWorkspace').hidden = !isAdmin;
  document.getElementById('adminSidebarNav').hidden = !isAdmin;
  document.getElementById('adminTopbarTools').hidden = !isAdmin;

  document.getElementById('userWorkspace').hidden = isAdmin;
  document.getElementById('userSidebarNav').hidden = isAdmin;
  document.getElementById('userTopbarTools').hidden = isAdmin;

  if (isAdmin) {
    switchSection('adminOverview');
    await refreshAdminConsole();
  } else {
    switchSection('userOverview');
    await refreshUserWorkspace();
  }
}

function bindEvents() {
  // Auth Tab Switcher & Password Toggle (ARIA tablist + keyboard arrows)
  const loginTabBtn = document.getElementById('showLoginTabBtn');
  const registerTabBtn = document.getElementById('showRegisterTabBtn');
  const setAuthTab = (tabName, focusTab = false) => {
    const isLogin = tabName === 'login';
    loginTabBtn.classList.toggle('active', isLogin);
    loginTabBtn.setAttribute('aria-selected', String(isLogin));
    loginTabBtn.tabIndex = isLogin ? 0 : -1;

    registerTabBtn.classList.toggle('active', !isLogin);
    registerTabBtn.setAttribute('aria-selected', String(!isLogin));
    registerTabBtn.tabIndex = isLogin ? -1 : 0;

    document.getElementById('loginForm').hidden = !isLogin;
    document.getElementById('registerForm').hidden = isLogin;
    setAuthAlert('');
    if (focusTab) (isLogin ? loginTabBtn : registerTabBtn).focus();
  };

  loginTabBtn.addEventListener('click', () => setAuthTab('login'));
  registerTabBtn.addEventListener('click', () => setAuthTab('register'));
  [loginTabBtn, registerTabBtn].forEach((tabBtn) => {
    tabBtn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        setAuthTab(tabBtn === loginTabBtn ? 'register' : 'login', true);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setAuthTab('login', true);
      } else if (event.key === 'End') {
        event.preventDefault();
        setAuthTab('register', true);
      }
    });
  });

  document.querySelectorAll('[data-toggle-password]').forEach((toggleBtn) => {
    toggleBtn.addEventListener('click', () => {
      const targetId = toggleBtn.dataset.togglePassword;
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;
      const icon = toggleBtn.querySelector('i');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      if (icon) icon.className = show ? 'bi bi-eye-slash' : 'bi bi-eye';
      toggleBtn.setAttribute('aria-pressed', String(show));
      toggleBtn.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    });
  });

  // Dọn trạng thái kết quả & file cũ khi đóng modal
  const resetPasswordTogglesIn = (container) => {
    container.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      const input = document.getElementById(btn.dataset.togglePassword);
      if (input) input.type = 'password';
      const icon = btn.querySelector('i');
      if (icon) icon.className = 'bi bi-eye';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Hiện mật khẩu');
    });
  };
  const accountModalEl = document.getElementById('accountModal');
  if (accountModalEl) {
    accountModalEl.addEventListener('hidden.bs.modal', () => {
      clearElement('accountResult');
      document.getElementById('changePasswordForm')?.reset();
      resetPasswordTogglesIn(accountModalEl);
    });
  }
  [
    { modalId: 'csvModal', formId: 'csvForm', resultId: 'csvResult' },
    { modalId: 'jsonModal', formId: 'jsonForm', resultId: 'jsonResult' },
    { modalId: 'invoiceModal', formId: 'invoiceForm', resultId: 'invoiceResult' },
  ].forEach(({ modalId, formId, resultId }) => {
    const modalEl = document.getElementById(modalId);
    if (!modalEl) return;
    modalEl.addEventListener('hidden.bs.modal', () => {
      clearElement(resultId);
      document.getElementById(formId)?.reset();
    });
  });
  const editResourceModalEl = document.getElementById('editResourceModal');
  if (editResourceModalEl) {
    editResourceModalEl.addEventListener('hidden.bs.modal', () => {
      appState.editingResource = null;
    });
  }

  // Mobile sidebar drawer (ARIA + focus trap + Escape + scroll lock + resize sync)
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    if (isMobileSidebarOpen()) {
      closeMobileSidebar({ restoreFocus: true });
    } else {
      openMobileSidebar();
    }
  });
  const closeSidebarBtn = document.getElementById('closeSidebarBtn');
  if (closeSidebarBtn) {
    closeSidebarBtn.addEventListener('click', () => closeMobileSidebar({ restoreFocus: true }));
  }
  const accountBtn = document.getElementById('accountButton');
  if (accountBtn) {
    accountBtn.addEventListener('click', () => closeMobileSidebar({ restoreFocus: false }));
  }
  document.getElementById('sidebarBackdrop').addEventListener('click', () => closeMobileSidebar({ restoreFocus: true }));
  document.addEventListener('keydown', handleDrawerKeydown);
  const handleSidebarMediaChange = (event) => {
    if (event.matches && isMobileSidebarOpen()) {
      closeMobileSidebar({ restoreFocus: false });
    }
  };
  if (typeof DESKTOP_SIDEBAR_MQ.addEventListener === 'function') {
    DESKTOP_SIDEBAR_MQ.addEventListener('change', handleSidebarMediaChange);
  } else if (typeof DESKTOP_SIDEBAR_MQ.addListener === 'function') {
    DESKTOP_SIDEBAR_MQ.addListener(handleSidebarMediaChange);
  }
  document.querySelectorAll('.sidebar-link').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });
  document.getElementById('quickAddTxBtn').addEventListener('click', () => {
    switchSection('userTransactions');
    document.getElementById('transactionAmount').focus();
  });

  // Auth submits (ALWAYS capture `form` BEFORE `await`!)
  document.getElementById('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = document.getElementById('loginSubmitBtn');
    const values = Object.fromEntries(new FormData(form).entries());
    setButtonLoading(submitBtn, true, 'Đang đăng nhập...');
    setAuthAlert('');
    try {
      const payload = await requestJson('api/auth.php?action=login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      await showApp(payload);
    } catch (error) {
      setAuthAlert(error.message, 'danger');
    } finally {
      setButtonLoading(submitBtn, false);
    }
  });

  document.getElementById('registerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = document.getElementById('registerSubmitBtn');
    const values = Object.fromEntries(new FormData(form).entries());
    setButtonLoading(submitBtn, true, 'Đang tạo tài khoản...');
    try {
      await requestJson('api/auth.php?action=register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      document.getElementById('showLoginTabBtn').click();
      setAuthAlert('Đăng ký thành công! Bạn có thể đăng nhập ngay.', 'success');
    } catch (error) {
      setAuthAlert(error.message, 'danger');
    } finally {
      setButtonLoading(submitBtn, false);
    }
  });

  document.getElementById('logoutButton').addEventListener('click', async () => {
    try {
      await requestJson('api/auth.php?action=logout', { method: 'POST' });
    } catch {
      // ignore
    }
    resetUiToLogin('Bạn đã đăng xuất an toàn.', 'info');
  });

  // Account Profile & Password
  document.getElementById('profileForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const resEl = document.getElementById('accountResult');
    const values = Object.fromEntries(new FormData(form).entries());
    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        const payload = await requestJson('api/auth.php?action=update_profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        appState.user = payload.user;
        document.getElementById('currentUserName').textContent = payload.user.name;
        document.getElementById('userAvatar').textContent = initialsOf(payload.user.name);
        resEl.className = 'small mt-3 text-success fw-medium';
        resEl.textContent = 'Đã cập nhật họ tên thành công.';
        showToast('Đã cập nhật họ tên thành công.', 'success');
      } catch (error) {
        resEl.className = 'small mt-3 text-danger fw-medium';
        resEl.textContent = error.message;
      }
    });
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const resEl = document.getElementById('accountResult');
    const values = Object.fromEntries(new FormData(form).entries());
    await withButtonLoading(submitBtn, 'Đang cập nhật...', async () => {
      try {
        const payload = await requestJson('api/auth.php?action=change_password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        if (payload.csrf_token) appState.csrfToken = payload.csrf_token;
        form.reset();
        resEl.className = 'small mt-3 text-success fw-medium';
        resEl.textContent = 'Đổi mật khẩu thành công.';
        showToast('Đổi mật khẩu thành công.', 'success');
      } catch (error) {
        resEl.className = 'small mt-3 text-danger fw-medium';
        resEl.textContent = error.message;
      }
    });
  });

  // User Workspace events
  document.getElementById('monthFilter').addEventListener('change', () => {
    document.getElementById('budgetMonth').value = document.getElementById('monthFilter').value;
    refreshUserWorkspace();
  });

  document.getElementById('transactionFilter').addEventListener('submit', (event) => {
    event.preventDefault();
    loadTransactions().catch((err) => setError(err.message));
  });
  document.getElementById('typeFilter').addEventListener('change', () => {
    loadTransactions().catch((err) => setError(err.message));
  });
  const tagFilterEl = document.getElementById('tagFilter');
  if (tagFilterEl) {
    tagFilterEl.addEventListener('change', () => {
      loadTransactions().catch((err) => setError(err.message));
    });
  }
  const resetTxFilterBtn = document.getElementById('resetTxFilterBtn');
  if (resetTxFilterBtn) {
    resetTxFilterBtn.addEventListener('click', () => {
      document.getElementById('typeFilter').value = '';
      if (tagFilterEl) tagFilterEl.value = '';
      document.getElementById('searchFilter').value = '';
      loadTransactions().catch((err) => setError(err.message));
    });
  }

  document.getElementById('addTransactionForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    if (values.wallet_id) values.wallet_id = Number(values.wallet_id);
    values.tag_ids = getSelectedTagIds('addTxTagsContainer');
    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/transactions.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        const txMonth = String(values.transaction_date || '').slice(0, 7);
        const filterMonth = document.getElementById('monthFilter').value;
        form.reset();
        document.getElementById('transactionDate').value = localDate();
        renderTagPicker('addTxTagsContainer', []);
        if (txMonth && filterMonth && txMonth !== filterMonth) {
          showToast(`Đã thêm giao dịch vào tháng ${txMonth} (bộ lọc hiện đang xem tháng ${filterMonth}).`, 'info');
        } else {
          setSuccess('Đã thêm giao dịch mới.');
        }
        await refreshUserWorkspace();
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('editTransactionForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'update';
    values.transaction_id = Number(values.transaction_id);
    values.amount = Number(values.amount);
    values.wallet_id = values.wallet_id ? Number(values.wallet_id) : null;
    values.tag_ids = getSelectedTagIds('editTxTagsContainer');
    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/transactions.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        getModalInstance('editTransactionModal')?.hide();
        setSuccess('Đã cập nhật giao dịch.');
        await refreshUserWorkspace();
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('editResourceForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editing = appState.editingResource;
    if (!editing) return;
    const form = event.currentTarget;
    const submitBtn = document.getElementById('editResourceSubmitBtn');
    const values = Object.fromEntries(new FormData(form).entries());
    values.id = editing.id;

    if (editing.resource === 'wallets') {
      values.opening_balance = Number(values.opening_balance);
      values.is_active = Boolean(form.querySelector('input[name="is_active"]')?.checked);
    } else if (editing.resource === 'budgets') {
      values.category_id = Number(values.category_id);
      values.limit_amount = Number(values.limit_amount);
    } else if (editing.resource === 'recurring') {
      values.amount = Number(values.amount);
      values.category_id = values.category_id ? Number(values.category_id) : null;
      values.is_active = Boolean(form.querySelector('input[name="is_active"]')?.checked);
    } else if (editing.resource === 'goals') {
      values.target_amount = Number(values.target_amount);
      values.saved_amount = Number(values.saved_amount);
    }

    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson(`api/resources.php?resource=${encodeURIComponent(editing.resource)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        getModalInstance('editResourceModal')?.hide();
        appState.editingResource = null;
        setSuccess('Đã cập nhật thông tin thành công.');
        await refreshAfterPlanningChange(editing.resource);
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('csvForm').addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/import_csv.php', 'csvResult', 'Nhập CSV thất bại');
  });
  document.getElementById('jsonForm').addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/import_json.php', 'jsonResult', 'Nhập JSON thất bại');
  });
  document.getElementById('invoiceForm').addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/upload_invoice.php', 'invoiceResult', 'OCR thất bại');
  });
  initUploadDropzones();
  document.getElementById('printReport').addEventListener('click', () => window.print());

  document.getElementById('walletForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.opening_balance = Number(values.opening_balance);
    await withButtonLoading(submitBtn, 'Đang tạo...', async () => {
      try {
        await requestJson('api/resources.php?resource=wallets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm ví mới.');
        await refreshAfterPlanningChange('wallets');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  const transferFromEl = document.getElementById('transferFrom');
  const transferToEl = document.getElementById('transferTo');
  if (transferFromEl && transferToEl) {
    transferFromEl.addEventListener('change', () => {
      if (transferFromEl.value === transferToEl.value) {
        const alt = [...transferToEl.options].find((o) => o.value !== transferFromEl.value);
        if (alt) transferToEl.value = alt.value;
      }
    });
  }

  document.getElementById('transferForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.from_wallet_id = Number(values.from_wallet_id);
    values.to_wallet_id = Number(values.to_wallet_id);
    values.amount = Number(values.amount);
    if (!values.from_wallet_id || !values.to_wallet_id || values.from_wallet_id === values.to_wallet_id) {
      setError('Ví nguồn và ví đích phải khác nhau.');
      return;
    }
    const prevFrom = String(values.from_wallet_id);
    const prevTo = String(values.to_wallet_id);
    await withButtonLoading(submitBtn, 'Đang chuyển...', async () => {
      try {
        await requestJson('api/transfer.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        document.getElementById('transferDate').value = localDate();
        if (transferFromEl && [...transferFromEl.options].some((o) => o.value === prevFrom)) {
          transferFromEl.value = prevFrom;
        }
        if (transferToEl && [...transferToEl.options].some((o) => o.value === prevTo)) {
          transferToEl.value = prevTo;
        }
        setSuccess('Đã chuyển tiền nội bộ thành công.');
        await Promise.all([loadPlanningResources(), loadTransactions(), loadDashboard()]);
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('userCategoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    await withButtonLoading(submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm danh mục cá nhân.');
        await refreshAfterPlanningChange('categories');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('budgetForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.category_id = Number(values.category_id);
    values.limit_amount = Number(values.limit_amount);
    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/resources.php?resource=budgets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        document.getElementById('budgetMonth').value = document.getElementById('monthFilter').value;
        setSuccess('Đã lưu ngân sách tháng.');
        await refreshAfterPlanningChange('budgets');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('recurringForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    values.category_id = values.category_id ? Number(values.category_id) : null;
    await withButtonLoading(submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=recurring', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        document.getElementById('recurringDate').value = localDate();
        setSuccess('Đã thêm khoản định kỳ.');
        await refreshAfterPlanningChange('recurring');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('goalForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.target_amount = Number(values.target_amount);
    values.saved_amount = Number(values.saved_amount);
    await withButtonLoading(submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm mục tiêu tiết kiệm.');
        await refreshAfterPlanningChange('goals');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('tagForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    await withButtonLoading(submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm tag mới.');
        await refreshAfterPlanningChange('tags');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('simulationForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.reduce_percent = Number(values.reduce_percent);
    values.month = document.getElementById('monthFilter').value;
    await withButtonLoading(submitBtn, 'Đang tính...', async () => {
      try {
        const payload = await requestJson('api/simulation.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        const resBox = document.getElementById('simulationResult');
        resBox.className = 'metric-box mt-3 small';
        const incomeRef = payload.reference_income_note
          ? ` (dựa trên ${payload.reference_income_note}: ${formatVnd(payload.reference_income)})`
          : '';
        resBox.textContent =
          `Giảm ${payload.reduce_percent}% danh mục ${payload.category}: tiết kiệm ${formatVnd(payload.reduction)}, ` +
          `ước tính chi sau điều chỉnh ${formatVnd(payload.adjusted_estimated_total)}, ` +
          `dư dự kiến ${formatVnd(payload.estimated_balance)}${incomeRef}.` +
          (payload.note ? ` (${payload.note})` : '');
      } catch (error) {
        setError(error.message);
      }
    });
  });

  // Admin Console events
  document.getElementById('refreshAdminBtn').addEventListener('click', refreshAdminConsole);
  document.getElementById('adminLogSeverity').addEventListener('change', () => {
    loadAdminLogs().catch((err) => setError(err.message));
  });

  document.getElementById('adminCreateUserForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'create_user';
    await withButtonLoading(submitBtn, 'Đang tạo...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã tạo tài khoản mới.');
        await Promise.all([loadAdminUsers(), loadAdminSummary()]);
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('adminCategoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'category';
    if (!values.category_id) delete values.category_id;
    else values.category_id = Number(values.category_id);
    await withButtonLoading(submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        resetAdminCategoryForm();
        setSuccess('Đã lưu danh mục chuẩn.');
        await loadAdminCategories();
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.getElementById('adminCatReset').addEventListener('click', () => {
    resetAdminCategoryForm();
  });

  document.getElementById('adminLabelForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'label';
    values.category_id = Number(values.category_id);
    await withButtonLoading(submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm nhãn huấn luyện chuẩn.');
        await Promise.all([loadAdminLabels(), loadAdminSummary()]);
      } catch (error) {
        setError(error.message);
      }
    });
  });

  document.querySelectorAll('.admin-retrain-btn').forEach((btn) => {
    btn.addEventListener('click', () => retrainModel(btn.dataset.model, btn));
  });

  const clearHistoryBtn = document.getElementById('clearAlertHistoryBtn');
  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener('click', () => {
      appState.notifications.history = [];
      renderAlertsCenter();
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  bindEvents();
  renderAlertsCenter();
  syncTopbarHeightVar();
  const topbarEl = document.querySelector('.app-topbar');
  if (topbarEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => syncTopbarHeightVar()).observe(topbarEl);
  }
  const currentMonth = localMonth();
  const today = localDate();
  document.getElementById('monthFilter').value = currentMonth;
  document.getElementById('budgetMonth').value = currentMonth;
  document.getElementById('transactionDate').value = today;
  document.getElementById('transferDate').value = today;
  document.getElementById('recurringDate').value = today;
  updateExportLinks();

  let chartResizeTimer = null;
  window.addEventListener('resize', () => {
    syncTopbarHeightVar();
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      const overviewSection = document.getElementById('sec-userOverview');
      if (overviewSection && overviewSection.hidden) {
        if (appState.lastDashboardData) appState.chartsDirty = true;
        return;
      }
      const nowCompact = window.innerWidth <= 480;
      if (nowCompact !== appState.lastChartCompact && appState.lastDashboardData) {
        renderCharts(appState.lastDashboardData);
        return;
      }
      Object.values(chartInstances).forEach((chart) => {
        if (chart && typeof chart.resize === 'function') chart.resize();
      });
    }, 150);
  });

  try {
    const payload = await requestJson('api/auth.php?action=session');
    if (payload && payload.authenticated && payload.user) {
      await showApp(payload);
    } else {
      resetUiToLogin('');
    }
  } catch {
    resetUiToLogin('');
  }
});
