import {
  ALERT_META,
  appState,
  classifyInsightSeverity,
  currentTimeLabel,
  formatFileSize,
} from './state.js';
import { runGuardedTask } from './api.js';

export const TOAST_DEFAULT_DURATION_MS = 5500;

export function clearElement(id) {
  const el = document.getElementById(id);
  if (el) el.replaceChildren();
}

export function syncTopbarHeightVar() {
  const topbar = document.querySelector('.app-topbar');
  if (!topbar) return;
  const h = Math.round(topbar.getBoundingClientRect().height);
  if (h > 0) {
    document.documentElement.style.setProperty('--topbar-h', `${h}px`);
  }
}

export function renderStructuredAlert(box, message = '', type = 'info', dismissible = false) {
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

export function createEmptyStateNode(iconClass, title, description = '', compact = false) {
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

export function renderTableEmptyState(tbody, colSpan, iconClass, title, description = '', compact = true) {
  if (!tbody) return;
  tbody.replaceChildren();
  const row = tbody.insertRow();
  row.className = 'table-empty-row';
  const cell = row.insertCell();
  cell.colSpan = colSpan;
  cell.className = 'border-0 p-2';
  cell.append(createEmptyStateNode(iconClass, title, description, compact));
}

export function renderTableErrorState(tbodyId, colSpan, message, retryFn = null) {
  const tbody = typeof tbodyId === 'string' ? document.getElementById(tbodyId) : tbodyId;
  if (!tbody) return;
  tbody.replaceChildren();
  const row = tbody.insertRow();
  row.className = 'table-empty-row table-error-row';
  const cell = row.insertCell();
  cell.colSpan = colSpan;
  cell.className = 'border-0 p-2';
  const node = createEmptyStateNode(
    'bi-wifi-off',
    'Không thể tải dữ liệu',
    message || 'Đã xảy ra lỗi kết nối. Vui lòng thử lại.',
    true
  );
  if (typeof retryFn === 'function') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-sm btn-outline-primary mt-2';
    retryBtn.textContent = 'Thử lại';
    retryBtn.addEventListener('click', () => {
      withButtonLoading(retryBtn, 'Đang tải...', () => retryFn());
    });
    node.append(retryBtn);
  }
  cell.append(node);
}

export function renderTableSkeleton(tbodyId, colSpan, rowsCount = 3) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody || (tbody.rows.length > 0 && !tbody.querySelector('.table-empty-row'))) return;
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

export function setChartEmpty(canvasId, isEmpty, title, description) {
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

export function renderAlertsCenter() {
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

export function recordNotificationHistory(message, variant) {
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

export function showToast(message, type = 'info', options = {}) {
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

export function setAuthAlert(message = '', type = 'danger') {
  renderStructuredAlert(document.getElementById('authAlert'), message, type, false);
}

export function setError(message = '') {
  if (message && !appState.user && document.getElementById('appPanel')?.hidden) {
    return;
  }
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
  if (message) {
    showToast(message, 'danger');
  }
}

export function setSuccess(message = '') {
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
  if (message) {
    showToast(message, 'success');
  }
}

export function reportApiError(error) {
  if (!error || error.isAuthExpired) return;
  setError(error.message || 'Đã xảy ra lỗi không xác định.');
}

export function setButtonLoading(btn, isLoading, loadingText = 'Đang xử lý...') {
  if (!btn) return;
  if (isLoading) {
    if (btn.dataset.originalHtml === undefined) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.dataset.busy = '1';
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
    delete btn.dataset.busy;
    btn.classList.remove('is-loading');
    btn.removeAttribute('aria-busy');
    if (btn.dataset.originalHtml !== undefined) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

export async function withButtonLoading(btn, loadingText, taskFn, guardKey = '') {
  if (btn && btn.dataset.busy === '1') {
    return undefined;
  }
  const run = async () => {
    setButtonLoading(btn, true, loadingText);
    try {
      return await taskFn();
    } finally {
      setButtonLoading(btn, false);
    }
  };
  return guardKey ? runGuardedTask(guardKey, run) : run();
}

export async function withFormSubmitGuard(form, btn, loadingText, taskFn) {
  if (!form) {
    return withButtonLoading(btn, loadingText, taskFn);
  }
  if (form.dataset.submitting === '1') {
    return undefined;
  }
  form.dataset.submitting = '1';
  setButtonLoading(btn, true, loadingText);
  try {
    return await taskFn();
  } finally {
    delete form.dataset.submitting;
    setButtonLoading(btn, false);
  }
}

export function statusBadge(status) {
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

export function applyResponsiveTableLabels(tbody) {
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

export function getModalInstance(modalId) {
  const modalEl = document.getElementById(modalId);
  const bs = typeof globalThis !== 'undefined' ? globalThis.bootstrap : undefined;
  if (!modalEl || !bs || !bs.Modal) return null;
  return bs.Modal.getOrCreateInstance(modalEl);
}

export function closeAllOpenModals() {
  const bs = typeof globalThis !== 'undefined' ? globalThis.bootstrap : undefined;
  if (bs && bs.Modal) {
    document.querySelectorAll('.modal.show').forEach((modalEl) => {
      const instance = bs.Modal.getInstance(modalEl);
      if (instance) instance.hide();
    });
  }
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => backdrop.remove());
  document.body.classList.remove('modal-open');
  document.body.style.removeProperty('overflow');
  document.body.style.removeProperty('padding-right');
}

export function confirmAction(message, options = {}) {
  const {
    title = 'Xác nhận thao tác',
    confirmLabel = 'Xác nhận',
    confirmVariant = 'danger',
  } = options;
  const modalEl = document.getElementById('confirmModal');
  const bs = typeof globalThis !== 'undefined' ? globalThis.bootstrap : undefined;
  if (!modalEl || !bs || !bs.Modal) {
    return Promise.resolve(typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(message) : false);
  }

  const openConfirm = () => new Promise((resolve) => {
    const titleEl = document.getElementById('confirmModalTitle');
    const bodyEl = document.getElementById('confirmModalBody');
    const okBtn = document.getElementById('confirmModalOkBtn');
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = message;
    if (!okBtn) {
      resolve(false);
      return;
    }
    okBtn.textContent = confirmLabel;
    okBtn.className = `btn btn-${confirmVariant}`;

    const modal = bs.Modal.getOrCreateInstance(modalEl);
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
      bs.Modal.getOrCreateInstance(modalEl).hide();
    });
  }
  return openConfirm();
}

export const DESKTOP_SIDEBAR_MQ = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(min-width: 1024px)')
  : { matches: true };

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

export function isMobileSidebarOpen() {
  const sidebar = document.getElementById('appSidebar');
  return Boolean(sidebar && sidebar.classList.contains('open'));
}

export function openMobileSidebar() {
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

export function closeMobileSidebar(options = {}) {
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

export function handleDrawerKeydown(event) {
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

const activeUploadPreviewUrls = new Map();

export function renderUploadPreview(input) {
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

export function renderPagination(containerId, pagination, onPageChange, itemLabel = 'mục') {
  const container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
  if (!container) return;
  container.replaceChildren();

  const total = Number(pagination?.total ?? 0);
  const page = Math.max(1, Number(pagination?.page ?? 1));
  const perPage = Math.max(1, Number(pagination?.per_page ?? 25));
  const totalPages = Math.max(1, Number(pagination?.total_pages ?? 1));

  if (total <= 0) {
    container.hidden = true;
    return;
  }
  container.hidden = false;

  const start = (page - 1) * perPage + 1;
  const end = Math.min(total, page * perPage);

  const info = document.createElement('div');
  info.className = 'pagination-info small text-secondary';
  info.textContent = `Hiển thị ${start}–${end} / ${total} ${itemLabel} (trang ${page}/${totalPages})`;
  container.append(info);

  if (totalPages <= 1) return;

  const nav = document.createElement('div');
  nav.className = 'pagination-controls d-flex flex-wrap align-items-center gap-1';
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', `Phân trang ${itemLabel}`);

  const makeBtn = (label, targetPage, { disabled = false, active = false, ariaLabel = '' } = {}) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn-sm ${active ? 'btn-primary' : 'btn-outline-secondary'}`;
    btn.textContent = label;
    btn.disabled = disabled || active;
    if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
    if (active) btn.setAttribute('aria-current', 'page');
    if (!disabled && !active && typeof onPageChange === 'function') {
      btn.addEventListener('click', () => onPageChange(targetPage));
    }
    return btn;
  };

  nav.append(makeBtn('Trước', page - 1, { disabled: page <= 1, ariaLabel: 'Trang trước' }));

  const pagesToShow = new Set([1, totalPages, page - 1, page, page + 1]);
  const sortedPages = [...pagesToShow].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  let lastPage = 0;
  sortedPages.forEach((p) => {
    if (lastPage && p - lastPage > 1) {
      const dots = document.createElement('span');
      dots.className = 'px-1 small text-secondary';
      dots.textContent = '…';
      nav.append(dots);
    }
    nav.append(makeBtn(String(p), p, { active: p === page, ariaLabel: `Trang ${p}` }));
    lastPage = p;
  });

  nav.append(makeBtn('Sau', page + 1, { disabled: page >= totalPages, ariaLabel: 'Trang sau' }));
  container.append(nav);
}

export function initUploadDropzones() {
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
        } catch {
          // Fallback if DataTransfer is restricted
        }
      }
    });
  });
}
