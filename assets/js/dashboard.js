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

function getChartTheme() {
  return {
    income: readCssToken('--chart-income', '#047857'),
    incomeFill: readCssToken('--chart-income-fill', 'rgba(4, 120, 87, 0.1)'),
    expense: readCssToken('--chart-expense', '#b91c1c'),
    expenseFill: readCssToken('--chart-expense-fill', 'rgba(185, 28, 28, 0.1)'),
    balance: readCssToken('--chart-balance', '#1d4ed8'),
    warning: readCssToken('--chart-warning', '#b45309'),
    grid: readCssToken('--chart-grid', '#e2e8f0'),
    axis: readCssToken('--chart-axis', '#4b5563'),
    surface: readCssToken('--chart-surface', '#ffffff'),
    font: readCssToken('--font-ui', 'Inter, Arial, sans-serif'),
    palette: [
      readCssToken('--chart-cat-1', '#1d4ed8'),
      readCssToken('--chart-cat-2', '#047857'),
      readCssToken('--chart-cat-3', '#b45309'),
      readCssToken('--chart-cat-4', '#b91c1c'),
      readCssToken('--chart-cat-5', '#6d28d9'),
      readCssToken('--chart-cat-6', '#0f766e'),
      readCssToken('--chart-cat-7', '#475569'),
    ],
  };
}

const appState = {
  user: null,
  permissions: [],
  csrfToken: '',
  wallets: [],
  categories: [],
  activeSection: '',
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

function setAuthAlert(message = '', type = 'danger') {
  renderStructuredAlert(document.getElementById('authAlert'), message, type, false);
}

function setError(message = '') {
  const box = document.getElementById('errorBox');
  renderStructuredAlert(box, message, 'danger', true);
  if (message) renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
}

function setSuccess(message = '') {
  const box = document.getElementById('successBox');
  renderStructuredAlert(box, message, 'success', true);
  if (message) renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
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
    }
    throw new Error(payload.error || `Yêu cầu thất bại (${response.status}).`);
  }
  return payload;
}

function destroyCharts() {
  Object.values(chartInstances).forEach((chart) => chart.destroy());
  Object.keys(chartInstances).forEach((key) => delete chartInstances[key]);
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
  closeMobileSidebar({ restoreFocus: false });
}

function resetUiToLogin(message = '', type = 'info') {
  closeMobileSidebar({ restoreFocus: false });
  appState.user = null;
  appState.permissions = [];
  appState.csrfToken = '';
  appState.wallets = [];
  appState.categories = [];
  destroyCharts();
  [
    'transactionRows', 'invoiceRows', 'forecastRows', 'anomalyRows',
    'walletCardsGrid', 'userCategoryRows', 'budgetRows', 'recurringRows', 'goalRows', 'tagList',
    'adminCategoryTotalsRows', 'adminModelRows', 'adminUsersRows', 'adminCategoriesRows',
    'adminLabelsRows', 'adminErrorLogsRows', 'adminAuditLogsRows',
  ].forEach(clearElement);
  document.getElementById('appPanel').hidden = true;
  document.getElementById('userWorkspace').hidden = true;
  document.getElementById('adminWorkspace').hidden = true;
  document.getElementById('userSidebarNav').hidden = true;
  document.getElementById('adminSidebarNav').hidden = true;
  document.getElementById('userTopbarTools').hidden = true;
  document.getElementById('adminTopbarTools').hidden = true;
  document.getElementById('authPanel').hidden = false;
  setAuthAlert(message, type);
  setError('');
  setSuccess('');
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

function renderCharts(data) {
  if (typeof Chart === 'undefined') {
    throw new Error('Không tải được Chart.js. Vui lòng tải lại trang.');
  }
  destroyCharts();
  const theme = getChartTheme();
  const isCompactViewport = window.innerWidth <= 480;
  const tickFontSize = isCompactViewport ? 10 : 12;
  const legendFontSize = isCompactViewport ? 11 : 12;
  const formatAxisVnd = (value) => (isCompactViewport ? formatCompactVnd(value) : formatVnd(value));

  Chart.defaults.font.family = theme.font;
  Chart.defaults.font.size = tickFontSize;
  Chart.defaults.color = theme.axis;

  const hasTrend = Array.isArray(data.trend) && data.trend.some((row) => Number(row.thu) > 0 || Number(row.chi) > 0);
  setChartEmpty('trendChart', !hasTrend, 'Chưa có dữ liệu dòng tiền 6 tháng', 'Thêm giao dịch thu hoặc chi để hệ thống vẽ biểu đồ xu hướng.');
  if (hasTrend) {
    chartInstances.trend = new Chart(document.getElementById('trendChart'), {
      data: {
        labels: data.trend.map((row) => isCompactViewport ? String(row.ym).slice(5) : row.ym),
        datasets: [
          { type: 'bar', label: 'Tổng thu', data: data.trend.map((row) => Number(row.thu)), backgroundColor: theme.income, borderRadius: 4 },
          { type: 'bar', label: 'Tổng chi', data: data.trend.map((row) => Number(row.chi)), backgroundColor: theme.expense, borderRadius: 4 },
          {
            type: 'line',
            label: 'Số dư ròng',
            data: data.trend.map((row) => Number(row.thu) - Number(row.chi)),
            borderColor: theme.balance,
            backgroundColor: theme.balance,
            borderWidth: 2,
            pointRadius: isCompactViewport ? 2 : 3,
            tension: 0.3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { boxWidth: isCompactViewport ? 10 : 12, padding: isCompactViewport ? 8 : 12, font: { size: legendFontSize } } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatVnd(ctx.raw)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, font: { size: tickFontSize } } },
          y: { grid: { color: theme.grid }, ticks: { maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: formatAxisVnd } },
        },
      },
    });
  }

  const hasCategories = Array.isArray(data.categories) && data.categories.some((row) => Number(row.total) > 0);
  setChartEmpty('donutChart', !hasCategories, 'Chưa có chi tiêu theo danh mục', 'Các khoản chi trong kỳ này sẽ hiển thị tỷ trọng tại đây.');
  if (hasCategories) {
    chartInstances.donut = new Chart(document.getElementById('donutChart'), {
      type: 'doughnut',
      data: {
        labels: data.categories.map((row) => row.name),
        datasets: [{ data: data.categories.map((row) => Number(row.total)), backgroundColor: theme.palette, borderWidth: 2, borderColor: theme.surface }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: isCompactViewport ? '58%' : '64%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: isCompactViewport ? 10 : 12, padding: isCompactViewport ? 8 : 12, font: { size: legendFontSize } } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${formatVnd(ctx.raw)}` } },
        },
      },
    });
  }

  const hasBudgets = Array.isArray(data.budgets) && data.budgets.length > 0;
  setChartEmpty('budgetChart', !hasBudgets, 'Chưa thiết lập ngân sách kỳ này', 'Vào mục Ngân sách & Kế hoạch để đặt hạn mức chi tiêu theo tháng.');
  if (hasBudgets) {
    const budgetValues = data.budgets.map((row) => {
      const limit = Number(row.limit_amount);
      return limit > 0 ? Number((Number(row.actual_amount) / limit * 100).toFixed(1)) : 0;
    });
    chartInstances.budget = new Chart(document.getElementById('budgetChart'), {
      type: 'bar',
      data: {
        labels: data.budgets.map((row) => row.name),
        datasets: [{
          label: 'Đã sử dụng (%)',
          data: budgetValues,
          borderRadius: 4,
          backgroundColor: budgetValues.map((value) => value > 100 ? theme.expense : (value >= 85 ? theme.warning : theme.income)),
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { boxWidth: isCompactViewport ? 10 : 12, font: { size: legendFontSize } } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.raw}%` } },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: theme.grid }, ticks: { maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: (value) => `${value}%` } },
          y: { grid: { display: false }, ticks: { font: { size: tickFontSize } } },
        },
      },
    });
  }

  const hasDaily = Array.isArray(data.daily) && data.daily.some((row) => Number(row.thu) > 0 || Number(row.chi) > 0);
  setChartEmpty('dailyChart', !hasDaily, 'Chưa có biến động thu chi theo ngày', 'Ghi nhận giao dịch trong kỳ để xem dòng tiền từng ngày.');
  if (hasDaily) {
    chartInstances.daily = new Chart(document.getElementById('dailyChart'), {
      type: 'line',
      data: {
        labels: data.daily.map((row) => row.day.slice(8)),
        datasets: [
          { label: 'Thu', data: data.daily.map((row) => Number(row.thu)), borderColor: theme.income, backgroundColor: theme.incomeFill, fill: true, pointRadius: isCompactViewport ? 1.5 : 3, tension: 0.25 },
          { label: 'Chi', data: data.daily.map((row) => Number(row.chi)), borderColor: theme.expense, backgroundColor: theme.expenseFill, fill: true, pointRadius: isCompactViewport ? 1.5 : 3, tension: 0.25 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { boxWidth: isCompactViewport ? 10 : 12, padding: isCompactViewport ? 8 : 12, font: { size: legendFontSize } } },
          tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatVnd(ctx.raw)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: isCompactViewport ? 6 : 12, autoSkip: true, maxRotation: 0, font: { size: tickFontSize } } },
          y: { grid: { color: theme.grid }, ticks: { maxTicksLimit: isCompactViewport ? 4 : 6, font: { size: tickFontSize }, callback: formatAxisVnd } },
        },
      },
    });
  }
}

function renderInsights(insights) {
  const box = document.getElementById('insightBox');
  box.replaceChildren();
  if (!insights.length) {
    box.textContent = 'Không có cảnh báo bất thường hoặc vượt ngân sách trong kỳ này.';
    return;
  }
  insights.forEach((insight) => {
    const line = document.createElement('div');
    line.className = 'd-flex align-items-start gap-2';
    const icon = document.createElement('i');
    icon.className = insight.includes('Cảnh báo') ? 'bi bi-exclamation-triangle-fill text-warning mt-1' : 'bi bi-lightbulb-fill text-primary mt-1';
    const text = document.createElement('span');
    text.textContent = insight;
    line.append(icon, text);
    box.append(line);
  });
}

async function loadDashboard() {
  const month = document.getElementById('monthFilter').value;
  const data = await requestJson(`api/dashboard_stats.php?month=${encodeURIComponent(month)}`);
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
  renderCharts(data);
}

async function loadForecast() {
  const month = document.getElementById('monthFilter').value;
  const data = await requestJson(`api/forecast.php?month=${encodeURIComponent(month)}`);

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

  const limBox = document.getElementById('forecastLimitations');
  limBox.replaceChildren();
  if (data.limitations && data.limitations.length) {
    limBox.classList.remove('d-none');
    data.limitations.forEach((msg) => {
      const div = document.createElement('div');
      div.textContent = `Lưu ý giới hạn: ${msg}`;
      limBox.append(div);
    });
  } else {
    limBox.classList.add('d-none');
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
    b.className = `badge rounded-pill ${item.layer === 'fixed' ? 'text-bg-primary' : (item.layer === 'seasonal' ? 'text-bg-warning' : 'text-bg-light text-dark border')}`;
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
      correct.addEventListener('click', () => sendAnomalyFeedback(alert.alert_id, 'correct'));
      const falsePositive = document.createElement('button');
      falsePositive.type = 'button';
      falsePositive.className = 'btn btn-sm btn-outline-danger';
      falsePositive.textContent = 'Sai';
      falsePositive.addEventListener('click', () => sendAnomalyFeedback(alert.alert_id, 'false_positive'));
      feedback.append(correct, falsePositive);
    } else {
      feedback.append(statusBadge(alert.feedback));
    }
  });
  applyResponsiveTableLabels(body);
}

async function sendAnomalyFeedback(alertId, feedback) {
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
}

async function loadTransactions() {
  const month = document.getElementById('monthFilter').value;
  const type = document.getElementById('typeFilter').value;
  const query = document.getElementById('searchFilter').value.trim();
  const params = new URLSearchParams({ month });
  if (type) params.set('type', type);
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
      typeBadge.className = `badge rounded-pill ${tx.transaction_type === 'Thu' ? 'text-bg-success' : (tx.transaction_type === 'Transfer' ? 'text-bg-primary' : 'text-bg-danger')}`;
      typeBadge.textContent = tx.transaction_type === 'Transfer' ? 'Chuyển ví' : tx.transaction_type;
      typeCell.append(typeBadge);

      const descCell = row.insertCell();
      const desc = document.createElement('div');
      desc.className = 'fw-semibold';
      desc.textContent = tx.description;
      const cat = document.createElement('small');
      cat.className = 'text-secondary';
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

      row.insertCell().textContent = tx.wallet_name || '—';

      const amount = row.insertCell();
      amount.className = `text-end ${tx.transaction_type === 'Thu' ? 'amount-income' : (tx.transaction_type === 'Transfer' ? 'amount-transfer' : 'amount-expense')}`;
      amount.textContent = `${tx.transaction_type === 'Thu' ? '+' : (tx.transaction_type === 'Chi' ? '-' : '')}${formatVnd(tx.amount)}`;

      row.insertCell().append(statusBadge(tx.reconcile_status));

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
      delBtn.addEventListener('click', () => deleteTransaction(tx.transaction_id));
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
  document.getElementById('editTxWallet').value = tx.wallet_id || '';
  document.getElementById('editTxAmount').value = tx.amount;
  document.getElementById('editTxCategory').value = tx.category_name || '';
  document.getElementById('editTxDesc').value = tx.description;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('editTransactionModal')).show();
}

async function deleteTransaction(transactionId) {
  if (!window.confirm('Bạn có chắc muốn xóa giao dịch này?')) return;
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
    const select = document.createElement('select');
    select.className = 'form-select form-select-sm';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'Chọn giao dịch chi...';
    select.append(emptyOpt);
    candidates.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.transaction_id;
      opt.textContent = `${c.transaction_date} · ${formatVnd(c.amount)} · ${c.description}`;
      if (String(c.transaction_id) === String(invoice.matched_tx_id)) opt.selected = true;
      select.append(opt);
    });
    selCell.append(select);
    row.insertCell().append(statusBadge(invoice.status));

    const actCell = row.insertCell();
    actCell.className = 'text-end text-nowrap';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-sm btn-primary';
    saveBtn.textContent = 'Xác nhận';
    saveBtn.disabled = invoice.status === 'Matched' || candidates.length === 0;
    saveBtn.addEventListener('click', () => {
      if (select.value) reconcileInvoice(invoice.invoice_id, Number(select.value));
    });
    actCell.append(saveBtn);
    if (invoice.matched_tx_id !== null) {
      const unmatchBtn = document.createElement('button');
      unmatchBtn.type = 'button';
      unmatchBtn.className = 'btn btn-sm btn-outline-secondary ms-1';
      unmatchBtn.textContent = 'Bỏ khớp';
      unmatchBtn.addEventListener('click', () => reconcileInvoice(invoice.invoice_id, null));
      actCell.append(unmatchBtn);
    }
  });
  applyResponsiveTableLabels(body);
}

async function reconcileInvoice(invoiceId, transactionId) {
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
}

function populateWalletSelects(wallets) {
  appState.wallets = wallets;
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
    wallets.forEach((w) => {
      const opt = document.createElement('option');
      opt.value = w.wallet_id;
      opt.textContent = `${w.name} (${formatVnd(w.current_balance)})`;
      select.append(opt);
    });
    if (prev && [...select.options].some((o) => o.value === prev)) {
      select.value = prev;
    } else if (id === 'transferTo' && wallets.length > 1) {
      select.value = String(wallets[1].wallet_id);
    }
  });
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
    emptyCol.className = 'col-12';
    emptyCol.append(createEmptyStateNode('bi-wallet2', 'Chưa có ví nào', 'Tạo ví Tiền mặt, Ngân hàng hoặc Ví điện tử ở biểu mẫu bên dưới để bắt đầu theo dõi số dư.', false));
    walletGrid.append(emptyCol);
  }
  walletsRes.wallets.forEach((w) => {
    const col = document.createElement('div');
    col.className = 'col-12 col-sm-6 col-xl-4';
    const card = document.createElement('div');
    card.className = `wallet-card ${w.wallet_type || 'other'} h-100`;

    const top = document.createElement('div');
    top.className = 'd-flex justify-content-between align-items-start gap-2';
    const titleWrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'fw-bold';
    title.textContent = w.name;
    const typeSub = document.createElement('small');
    typeSub.className = 'text-secondary';
    const meta = walletTypeMeta[w.wallet_type] || walletTypeMeta.other;
    typeSub.textContent = meta.label;
    titleWrap.append(title, typeSub);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', () => deletePlanningItem('wallets', w.wallet_id, `Xóa ví "${w.name}"?`));
    top.append(titleWrap, delBtn);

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
      act.className = 'text-end';
      if (Number(c.is_custom)) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-sm btn-outline-danger';
        del.textContent = 'Xóa';
        del.addEventListener('click', () => deletePlanningItem('categories', c.category_id, `Xóa danh mục "${c.name}"?`));
        act.append(del);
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
      act.className = 'text-end';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('budgets', b.budget_id, 'Xóa hạn mức ngân sách này?'));
      act.append(del);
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
      row.insertCell().textContent = r.name;
      row.insertCell().textContent = freqLabels[r.frequency] || r.frequency;
      row.insertCell().textContent = r.next_run_date;
      const amt = row.insertCell();
      amt.className = 'text-end fw-semibold';
      amt.textContent = formatVnd(r.amount);
      const act = row.insertCell();
      act.className = 'text-end';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('recurring', r.rule_id, `Xóa khoản định kỳ "${r.name}"?`));
      act.append(del);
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
      row.insertCell().textContent = g.name;
      const pct = g.target_amount > 0 ? Math.min(100, Math.round(Number(g.saved_amount) / Number(g.target_amount) * 100)) : 0;
      const progCell = row.insertCell();
      const barWrap = document.createElement('div');
      barWrap.className = 'progress progress-thin';
      const bar = document.createElement('div');
      bar.className = 'progress-bar bg-success';
      bar.style.width = `${pct}%`;
      barWrap.append(bar);
      const pctText = document.createElement('small');
      pctText.className = 'text-secondary';
      pctText.textContent = `${pct}%`;
      progCell.append(barWrap, pctText);
      const amt = row.insertCell();
      amt.className = 'text-end small';
      amt.textContent = `${formatVnd(g.saved_amount)} / ${formatVnd(g.target_amount)}`;
      row.insertCell().append(statusBadge(g.status));
      const act = row.insertCell();
      act.className = 'text-end';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-sm btn-outline-danger';
      del.textContent = 'Xóa';
      del.addEventListener('click', () => deletePlanningItem('goals', g.goal_id, `Xóa mục tiêu "${g.name}"?`));
      act.append(del);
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

async function deletePlanningItem(resource, id, confirmText) {
  if (!window.confirm(confirmText)) return;
  try {
    await requestJson(`api/resources.php?resource=${encodeURIComponent(resource)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    setSuccess('Đã xóa mục đã chọn.');
    await refreshUserWorkspace();
  } catch (error) {
    setError(error.message);
  }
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
    setError(error.message);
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
  preview.replaceChildren();
  if (!file) {
    preview.hidden = true;
    return;
  }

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
      met.textContent = typeof m.metrics === 'string' ? m.metrics : JSON.stringify(m.metrics);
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
    roleSelect.addEventListener('change', () => updateAdminUser(u.user_id, roleSelect.value, Boolean(Number(u.is_active))));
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
    toggleBtn.addEventListener('click', () => updateAdminUser(u.user_id, u.role, !Number(u.is_active)));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.disabled = isSelf;
    delBtn.addEventListener('click', () => deleteAdminUser(u.user_id, u.email));
    act.append(toggleBtn, delBtn);
  });
  applyResponsiveTableLabels(body);
}

async function updateAdminUser(userId, role, isActive) {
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
}

async function deleteAdminUser(userId, email) {
  if (!window.confirm(`Bạn chắc chắn muốn xóa tài khoản ${email}? Toàn bộ dữ liệu liên quan sẽ bị xóa.`)) return;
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
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-outline-danger';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`Xóa danh mục chuẩn "${c.name}"?`)) return;
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_category', category_id: c.category_id }),
        });
        setSuccess('Đã xóa danh mục chuẩn.');
        await loadAdminCategories();
      } catch (error) {
        setError(error.message);
      }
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
      det.textContent = typeof a.details === 'string' ? a.details : JSON.stringify(a.details || {});
    });
    applyResponsiveTableLabels(auditBody);
  }
}

async function retrainModel(modelType) {
  const card = document.getElementById('adminRetrainCard');
  card.classList.remove('d-none');
  card.textContent = `Đang chạy đánh giá mô hình ${modelType} trên dữ liệu thực tế...`;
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
      pill.className = 'badge text-bg-light border text-dark px-2 py-1';
      pill.textContent = `${key}: ${val}`;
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
    setError(error.message);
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

  document.getElementById('toggleLoginPassword').addEventListener('click', () => {
    const input = document.getElementById('loginPassword');
    const toggleBtn = document.getElementById('toggleLoginPassword');
    const icon = toggleBtn.querySelector('i');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    icon.className = show ? 'bi bi-eye-slash' : 'bi bi-eye';
    toggleBtn.setAttribute('aria-pressed', String(show));
    toggleBtn.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  });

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
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const payload = await requestJson('api/auth.php?action=update_profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      appState.user = payload.user;
      document.getElementById('currentUserName').textContent = payload.user.name;
      document.getElementById('userAvatar').textContent = initialsOf(payload.user.name);
      document.getElementById('accountResult').textContent = 'Đã cập nhật họ tên thành công.';
    } catch (error) {
      document.getElementById('accountResult').textContent = error.message;
    }
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const payload = await requestJson('api/auth.php?action=change_password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (payload.csrf_token) appState.csrfToken = payload.csrf_token;
      form.reset();
      document.getElementById('accountResult').textContent = 'Đổi mật khẩu thành công.';
    } catch (error) {
      document.getElementById('accountResult').textContent = error.message;
    }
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

  document.getElementById('addTransactionForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    if (values.wallet_id) values.wallet_id = Number(values.wallet_id);
    try {
      await requestJson('api/transactions.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      document.getElementById('transactionDate').value = localDate();
      setSuccess('Đã thêm giao dịch mới.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('editTransactionForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'update';
    values.transaction_id = Number(values.transaction_id);
    values.amount = Number(values.amount);
    values.wallet_id = values.wallet_id ? Number(values.wallet_id) : null;
    try {
      await requestJson('api/transactions.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      bootstrap.Modal.getOrCreateInstance(document.getElementById('editTransactionModal')).hide();
      setSuccess('Đã cập nhật giao dịch.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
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
    const values = Object.fromEntries(new FormData(form).entries());
    values.opening_balance = Number(values.opening_balance);
    try {
      await requestJson('api/resources.php?resource=wallets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      setSuccess('Đã thêm ví mới.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('transferForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.from_wallet_id = Number(values.from_wallet_id);
    values.to_wallet_id = Number(values.to_wallet_id);
    values.amount = Number(values.amount);
    try {
      await requestJson('api/transfer.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      document.getElementById('transferDate').value = localDate();
      setSuccess('Đã chuyển tiền nội bộ thành công.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('userCategoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      await requestJson('api/resources.php?resource=categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      setSuccess('Đã thêm danh mục cá nhân.');
      await loadPlanningResources();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('budgetForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.category_id = Number(values.category_id);
    values.limit_amount = Number(values.limit_amount);
    try {
      await requestJson('api/resources.php?resource=budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      document.getElementById('budgetMonth').value = document.getElementById('monthFilter').value;
      setSuccess('Đã lưu ngân sách tháng.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('recurringForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    values.category_id = values.category_id ? Number(values.category_id) : null;
    try {
      await requestJson('api/resources.php?resource=recurring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      document.getElementById('recurringDate').value = localDate();
      setSuccess('Đã thêm khoản định kỳ.');
      await refreshUserWorkspace();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('goalForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.target_amount = Number(values.target_amount);
    values.saved_amount = Number(values.saved_amount);
    try {
      await requestJson('api/resources.php?resource=goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      setSuccess('Đã thêm mục tiêu tiết kiệm.');
      await loadPlanningResources();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('tagForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      await requestJson('api/resources.php?resource=tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      form.reset();
      setSuccess('Đã thêm tag mới.');
      await loadPlanningResources();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('simulationForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.reduce_percent = Number(values.reduce_percent);
    values.month = document.getElementById('monthFilter').value;
    try {
      const payload = await requestJson('api/simulation.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const resBox = document.getElementById('simulationResult');
      resBox.className = 'metric-box mt-3 small';
      resBox.textContent =
        `Giảm ${payload.reduce_percent}% danh mục ${payload.category}: tiết kiệm ${formatVnd(payload.reduction)}, ` +
        `ước tính chi sau điều chỉnh ${formatVnd(payload.adjusted_estimated_total)}, ` +
        `dư dự kiến ${formatVnd(payload.estimated_balance)}.` +
        (payload.note ? ` (${payload.note})` : '');
    } catch (error) {
      setError(error.message);
    }
  });

  // Admin Console events
  document.getElementById('refreshAdminBtn').addEventListener('click', refreshAdminConsole);
  document.getElementById('adminLogSeverity').addEventListener('change', () => {
    loadAdminLogs().catch((err) => setError(err.message));
  });

  document.getElementById('adminCreateUserForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'create_user';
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

  document.getElementById('adminCategoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'category';
    if (!values.category_id) delete values.category_id;
    else values.category_id = Number(values.category_id);
    try {
      await requestJson('api/admin.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      document.getElementById('adminCatId').value = '';
      form.reset();
      setSuccess('Đã lưu danh mục chuẩn.');
      await loadAdminCategories();
    } catch (error) {
      setError(error.message);
    }
  });

  document.getElementById('adminCatReset').addEventListener('click', () => {
    document.getElementById('adminCatId').value = '';
    document.getElementById('adminCategoryForm').reset();
  });

  document.getElementById('adminLabelForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'label';
    values.category_id = Number(values.category_id);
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

  document.querySelectorAll('.admin-retrain-btn').forEach((btn) => {
    btn.addEventListener('click', () => retrainModel(btn.dataset.model));
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  bindEvents();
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
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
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
