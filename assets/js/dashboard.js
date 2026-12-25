import {
  SECTION_META,
  appState,
  formatVnd,
  initialsOf,
  localDate,
  localMonth,
  resetPaginationState,
  resetSyncFlags,
} from './modules/state.js';
import {
  requestJson,
  resetInFlightTasks,
  resetLoaderSequences,
  setAuthExpiredHandler,
} from './modules/api.js';
import {
  DESKTOP_SIDEBAR_MQ,
  clearElement,
  closeAllOpenModals,
  closeMobileSidebar,
  getModalInstance,
  handleDrawerKeydown,
  initUploadDropzones,
  isMobileSidebarOpen,
  openMobileSidebar,
  renderAlertsCenter,
  renderStructuredAlert,
  reportApiError,
  setAuthAlert,
  setError,
  setSuccess,
  showToast,
  syncTopbarHeightVar,
  withButtonLoading,
  withFormSubmitGuard,
} from './modules/ui.js';
import {
  chartInstances,
  destroyCharts,
  renderCharts,
  resizeCharts,
} from './modules/charts.js';
import {
  ensureUserSectionFresh,
  executeDueRecurringRules,
  getSelectedTagIds,
  handleMonthFilterChange,
  refreshAfterPlanningChange,
  refreshAfterUserMutation,
  refreshUserLoaders,
  refreshUserWorkspace,
  renderTagPicker,
  submitUpload,
  updateExportLinks,
} from './modules/user_workspace.js';
import {
  ensureAdminSectionFresh,
  refreshAdminConsole,
  refreshAdminLoaders,
  refreshAfterAdminMutation,
  resetAdminCategoryForm,
  retrainModel,
} from './modules/admin_console.js';

export function resetUiToLogin(message = '', type = 'info') {
  closeMobileSidebar({ restoreFocus: false });
  closeAllOpenModals();
  appState.user = null;
  appState.permissions = [];
  appState.csrfToken = '';
  appState.wallets = [];
  appState.categories = [];
  appState.tags = [];
  appState.activeSection = '';
  appState.lastDashboardData = null;
  appState.chartsDirty = false;
  appState.editingResource = null;
  resetSyncFlags();
  resetPaginationState();
  resetLoaderSequences();
  resetInFlightTasks();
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
    'transactionsPagination', 'invoicesPagination',
    'adminErrorLogsPagination', 'adminAuditLogsPagination',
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

  ['typeFilter', 'tagFilter', 'searchFilter', 'dateFromFilter', 'dateToFilter', 'adminLogSeverity', 'adminLogDateFrom', 'adminLogDateTo'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  const setHidden = (id, hidden) => {
    const el = document.getElementById(id);
    if (el) el.hidden = hidden;
  };
  setHidden('appPanel', true);
  setHidden('userWorkspace', true);
  setHidden('adminWorkspace', true);
  setHidden('userSidebarNav', true);
  setHidden('adminSidebarNav', true);
  setHidden('userTopbarTools', true);
  setHidden('adminTopbarTools', true);
  setHidden('authPanel', false);
  setAuthAlert(message, type);
  renderStructuredAlert(document.getElementById('errorBox'), '', 'danger', false);
  renderStructuredAlert(document.getElementById('successBox'), '', 'success', false);
}

setAuthExpiredHandler(resetUiToLogin);

export function switchSection(sectionKey, options = {}) {
  const { skipFreshCheck = false } = options;
  if (!sectionKey) return;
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
    const titleEl = document.getElementById('topbarTitle');
    const subEl = document.getElementById('topbarSubtitle');
    if (titleEl) titleEl.textContent = meta.title;
    if (subEl) subEl.textContent = meta.subtitle;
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
        resizeCharts();
      }
    });
  }

  if (!skipFreshCheck && appState.user) {
    if (sectionKey.startsWith('admin')) {
      ensureAdminSectionFresh(sectionKey).catch(reportApiError);
    } else {
      ensureUserSectionFresh(sectionKey).catch(reportApiError);
    }
  }
}

export async function ensurePublicCsrfToken() {
  if (appState.csrfToken) return appState.csrfToken;
  const payload = await requestJson('api/auth.php?action=session');
  if (payload && payload.csrf_token) {
    appState.csrfToken = payload.csrf_token;
  }
  return appState.csrfToken;
}

export async function handleLogout(triggerBtn = null) {
  let result = { ok: false };
  await withButtonLoading(triggerBtn, 'Đang thoát...', async () => {
    try {
      await requestJson('api/auth.php?action=logout', { method: 'POST' });
      resetUiToLogin('Bạn đã đăng xuất an toàn.', 'info');
      result = { ok: true };
    } catch (error) {
      if (error && error.isAuthExpired) {
        result = { ok: true, expired: true };
        return;
      }
      setError(`Đăng xuất thất bại: ${error.message} Phiên trên máy chủ có thể vẫn đang hoạt động, vui lòng thử lại.`);
      result = { ok: false, error };
    }
  }, 'auth-logout');
  return result;
}

export async function showApp(payload) {
  resetSyncFlags();
  resetPaginationState();
  resetLoaderSequences();
  appState.user = payload.user;
  appState.permissions = payload.permissions || [];
  if (payload.csrf_token) appState.csrfToken = payload.csrf_token;

  const setHidden = (id, hidden) => {
    const el = document.getElementById(id);
    if (el) el.hidden = hidden;
  };
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setHidden('authPanel', true);
  setHidden('appPanel', false);
  requestAnimationFrame(() => syncTopbarHeightVar());
  setText('currentUserName', appState.user.name);
  setText('currentUserEmail', appState.user.email);
  setText('userAvatar', initialsOf(appState.user.name));
  const profileFullName = document.getElementById('profileFullName');
  if (profileFullName) profileFullName.value = appState.user.name;

  const isAdmin = appState.user.role === 'admin';
  setText('currentUserRole', isAdmin ? 'Admin' : 'User');
  setText('sidebarRoleSubtitle', isAdmin ? 'Quản trị hệ thống' : 'Tài chính cá nhân');

  setHidden('adminWorkspace', !isAdmin);
  setHidden('adminSidebarNav', !isAdmin);
  setHidden('adminTopbarTools', !isAdmin);

  setHidden('userWorkspace', isAdmin);
  setHidden('userSidebarNav', isAdmin);
  setHidden('userTopbarTools', isAdmin);

  if (isAdmin) {
    switchSection('adminOverview', { skipFreshCheck: true });
    await refreshAdminLoaders(['adminSummary']);
  } else {
    switchSection('userOverview', { skipFreshCheck: true });
    await refreshUserWorkspace();
  }
}

export function bindEvents() {
  // Auth Tab Switcher & Password Toggle (ARIA tablist + keyboard arrows)
  const loginTabBtn = document.getElementById('showLoginTabBtn');
  const registerTabBtn = document.getElementById('showRegisterTabBtn');
  const setAuthTab = (tabName, focusTab = false) => {
    if (!loginTabBtn || !registerTabBtn) return;
    const isLogin = tabName === 'login';
    loginTabBtn.classList.toggle('active', isLogin);
    loginTabBtn.setAttribute('aria-selected', String(isLogin));
    loginTabBtn.tabIndex = isLogin ? 0 : -1;

    registerTabBtn.classList.toggle('active', !isLogin);
    registerTabBtn.setAttribute('aria-selected', String(!isLogin));
    registerTabBtn.tabIndex = isLogin ? -1 : 0;

    const loginFormEl = document.getElementById('loginForm');
    const registerFormEl = document.getElementById('registerForm');
    if (loginFormEl) loginFormEl.hidden = !isLogin;
    if (registerFormEl) registerFormEl.hidden = isLogin;
    setAuthAlert('');
    if (focusTab) (isLogin ? loginTabBtn : registerTabBtn).focus();
  };

  if (loginTabBtn && registerTabBtn) {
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
  }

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
  document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
    if (isMobileSidebarOpen()) {
      closeMobileSidebar({ restoreFocus: true });
    } else {
      openMobileSidebar();
    }
  });
  document.getElementById('closeSidebarBtn')?.addEventListener('click', () => closeMobileSidebar({ restoreFocus: true }));
  document.getElementById('accountButton')?.addEventListener('click', () => closeMobileSidebar({ restoreFocus: false }));
  document.getElementById('sidebarBackdrop')?.addEventListener('click', () => closeMobileSidebar({ restoreFocus: true }));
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
  document.getElementById('quickAddTxBtn')?.addEventListener('click', () => {
    switchSection('userTransactions');
    document.getElementById('transactionAmount')?.focus();
  });

  // Auth submits (capture `form` BEFORE `await` + anti double-submit guard)
  document.getElementById('loginForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = document.getElementById('loginSubmitBtn');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang đăng nhập...', async () => {
      setAuthAlert('');
      try {
        await ensurePublicCsrfToken();
        const payload = await requestJson('api/auth.php?action=login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        await showApp(payload);
      } catch (error) {
        setAuthAlert(error.message, 'danger');
      }
    });
  });

  document.getElementById('registerForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = document.getElementById('registerSubmitBtn');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang tạo tài khoản...', async () => {
      try {
        await ensurePublicCsrfToken();
        const payload = await requestJson('api/auth.php?action=register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        if (payload && payload.csrf_token) {
          appState.csrfToken = payload.csrf_token;
        }
        form.reset();
        document.getElementById('showLoginTabBtn')?.click();
        setAuthAlert('Đăng ký thành công! Bạn có thể đăng nhập ngay.', 'success');
      } catch (error) {
        setAuthAlert(error.message, 'danger');
      }
    });
  });

  const logoutBtn = document.getElementById('logoutButton');
  logoutBtn?.addEventListener('click', () => {
    handleLogout(logoutBtn);
  });

  // Account Profile & Password
  document.getElementById('profileForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const resEl = document.getElementById('accountResult');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        const payload = await requestJson('api/auth.php?action=update_profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        appState.user = payload.user;
        const nameEl = document.getElementById('currentUserName');
        const avatarEl = document.getElementById('userAvatar');
        if (nameEl) nameEl.textContent = payload.user.name;
        if (avatarEl) avatarEl.textContent = initialsOf(payload.user.name);
        if (resEl) {
          resEl.className = 'small mt-3 text-success fw-medium';
          resEl.textContent = 'Đã cập nhật họ tên thành công.';
        }
        showToast('Đã cập nhật họ tên thành công.', 'success');
      } catch (error) {
        if (resEl && !error.isAuthExpired) {
          resEl.className = 'small mt-3 text-danger fw-medium';
          resEl.textContent = error.message;
        }
      }
    });
  });

  document.getElementById('changePasswordForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const resEl = document.getElementById('accountResult');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang cập nhật...', async () => {
      try {
        const payload = await requestJson('api/auth.php?action=change_password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        if (payload.csrf_token) appState.csrfToken = payload.csrf_token;
        form.reset();
        if (resEl) {
          resEl.className = 'small mt-3 text-success fw-medium';
          resEl.textContent = 'Đổi mật khẩu thành công.';
        }
        showToast('Đổi mật khẩu thành công.', 'success');
      } catch (error) {
        if (resEl && !error.isAuthExpired) {
          resEl.className = 'small mt-3 text-danger fw-medium';
          resEl.textContent = error.message;
        }
      }
    });
  });

  // User Workspace events
  document.getElementById('monthFilter')?.addEventListener('change', () => {
    const monthVal = document.getElementById('monthFilter')?.value || '';
    const budgetMonthEl = document.getElementById('budgetMonth');
    if (budgetMonthEl) budgetMonthEl.value = monthVal;
    handleMonthFilterChange().catch(reportApiError);
  });

  const triggerTxFilterReload = (buttonEl = null) => {
    const dateFrom = (document.getElementById('dateFromFilter')?.value || '').trim();
    const dateTo = (document.getElementById('dateToFilter')?.value || '').trim();
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.');
      return;
    }
    appState.pagination.txPage = 1;
    updateExportLinks();
    if (buttonEl) {
      withButtonLoading(buttonEl, 'Đang lọc...', () => refreshUserLoaders(['transactions']));
    } else {
      refreshUserLoaders(['transactions']);
    }
  };

  document.getElementById('transactionFilter')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
    triggerTxFilterReload(submitBtn);
  });
  document.getElementById('typeFilter')?.addEventListener('change', () => {
    triggerTxFilterReload();
  });
  const tagFilterEl = document.getElementById('tagFilter');
  tagFilterEl?.addEventListener('change', () => {
    triggerTxFilterReload();
  });
  document.getElementById('dateFromFilter')?.addEventListener('change', () => {
    triggerTxFilterReload();
  });
  document.getElementById('dateToFilter')?.addEventListener('change', () => {
    triggerTxFilterReload();
  });
  document.getElementById('resetTxFilterBtn')?.addEventListener('click', () => {
    const typeEl = document.getElementById('typeFilter');
    const searchEl = document.getElementById('searchFilter');
    const dateFromEl = document.getElementById('dateFromFilter');
    const dateToEl = document.getElementById('dateToFilter');
    if (typeEl) typeEl.value = '';
    if (tagFilterEl) tagFilterEl.value = '';
    if (searchEl) searchEl.value = '';
    if (dateFromEl) dateFromEl.value = '';
    if (dateToEl) dateToEl.value = '';
    appState.pagination.txPage = 1;
    updateExportLinks();
    refreshUserLoaders(['transactions']);
  });

  document.getElementById('addTransactionForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    if (values.wallet_id) values.wallet_id = Number(values.wallet_id);
    values.tag_ids = getSelectedTagIds('addTxTagsContainer');
    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/transactions.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        const txMonth = String(values.transaction_date || '').slice(0, 7);
        const filterMonth = document.getElementById('monthFilter')?.value || '';
        form.reset();
        const txDateEl = document.getElementById('transactionDate');
        if (txDateEl) txDateEl.value = localDate();
        renderTagPicker('addTxTagsContainer', []);
        if (txMonth && filterMonth && txMonth !== filterMonth) {
          showToast(`Đã thêm giao dịch vào tháng ${txMonth} (bộ lọc hiện đang xem tháng ${filterMonth}).`, 'info');
        } else {
          setSuccess('Đã thêm giao dịch mới.');
        }
        await refreshAfterUserMutation(['transactions', 'wallets'], ['dashboard', 'forecast', 'anomalies']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('editTransactionForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'update';
    values.transaction_id = Number(values.transaction_id);
    values.amount = Number(values.amount);
    values.wallet_id = values.wallet_id ? Number(values.wallet_id) : null;
    values.tag_ids = getSelectedTagIds('editTxTagsContainer');
    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/transactions.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        getModalInstance('editTransactionModal')?.hide();
        setSuccess('Đã cập nhật giao dịch.');
        await refreshAfterUserMutation(['transactions', 'wallets'], ['dashboard', 'forecast', 'anomalies']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('editResourceForm')?.addEventListener('submit', async (event) => {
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

    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson(`api/resources.php?resource=${encodeURIComponent(editing.resource)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        getModalInstance('editResourceModal')?.hide();
        appState.editingResource = null;
        setSuccess('Đã cập nhật thông tin thành công.');
        await refreshAfterPlanningChange(editing.resource, 'update');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('csvForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/import_csv.php', 'csvResult', 'Nhập CSV thất bại', {
      immediateRefresh: ['transactions', 'wallets'],
      staleRefresh: ['dashboard', 'forecast', 'anomalies'],
    });
  });
  document.getElementById('jsonForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/import_json.php', 'jsonResult', 'Nhập JSON thất bại', {
      immediateRefresh: ['transactions', 'wallets'],
      staleRefresh: ['dashboard', 'forecast', 'anomalies'],
    });
  });
  document.getElementById('invoiceForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitUpload(event.currentTarget, 'api/upload_invoice.php', 'invoiceResult', 'OCR thất bại', {
      immediateRefresh: ['transactions'],
      staleRefresh: [],
    });
  });
  initUploadDropzones();
  document.getElementById('printReport')?.addEventListener('click', () => window.print());

  document.getElementById('walletForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.opening_balance = Number(values.opening_balance);
    await withFormSubmitGuard(form, submitBtn, 'Đang tạo...', async () => {
      try {
        await requestJson('api/resources.php?resource=wallets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm ví mới.');
        await refreshAfterPlanningChange('wallets', 'create');
      } catch (error) {
        reportApiError(error);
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

  document.getElementById('transferForm')?.addEventListener('submit', async (event) => {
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
    await withFormSubmitGuard(form, submitBtn, 'Đang chuyển...', async () => {
      try {
        await requestJson('api/transfer.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        const transferDateEl = document.getElementById('transferDate');
        if (transferDateEl) transferDateEl.value = localDate();
        if (transferFromEl && [...transferFromEl.options].some((o) => o.value === prevFrom)) {
          transferFromEl.value = prevFrom;
        }
        if (transferToEl && [...transferToEl.options].some((o) => o.value === prevTo)) {
          transferToEl.value = prevTo;
        }
        setSuccess('Đã chuyển tiền nội bộ thành công.');
        await refreshAfterUserMutation(['wallets'], ['transactions', 'dashboard']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('userCategoryForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm danh mục cá nhân.');
        await refreshAfterPlanningChange('categories', 'create');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('budgetForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.category_id = Number(values.category_id);
    values.limit_amount = Number(values.limit_amount);
    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/resources.php?resource=budgets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        const budgetMonthEl = document.getElementById('budgetMonth');
        if (budgetMonthEl) budgetMonthEl.value = document.getElementById('monthFilter')?.value || localMonth();
        setSuccess('Đã lưu ngân sách tháng.');
        await refreshAfterPlanningChange('budgets', 'create');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  const runDueRecurringBtn = document.getElementById('runDueRecurringBtn');
  runDueRecurringBtn?.addEventListener('click', () => {
    executeDueRecurringRules(runDueRecurringBtn);
  });

  document.getElementById('recurringForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.amount = Number(values.amount);
    values.category_id = values.category_id ? Number(values.category_id) : null;
    await withFormSubmitGuard(form, submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=recurring', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        const recDateEl = document.getElementById('recurringDate');
        if (recDateEl) recDateEl.value = localDate();
        setSuccess('Đã thêm khoản định kỳ.');
        await refreshAfterPlanningChange('recurring', 'create');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('goalForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.target_amount = Number(values.target_amount);
    values.saved_amount = Number(values.saved_amount);
    await withFormSubmitGuard(form, submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm mục tiêu tiết kiệm.');
        await refreshAfterPlanningChange('goals', 'create');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('tagForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    await withFormSubmitGuard(form, submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/resources.php?resource=tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm tag mới.');
        await refreshAfterPlanningChange('tags', 'create');
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('simulationForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.reduce_percent = Number(values.reduce_percent);
    values.month = document.getElementById('monthFilter')?.value || localMonth();
    await withFormSubmitGuard(form, submitBtn, 'Đang tính...', async () => {
      try {
        const payload = await requestJson('api/simulation.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        const resBox = document.getElementById('simulationResult');
        if (resBox) {
          resBox.className = 'metric-box mt-3 small';
          const incomeRef = payload.reference_income_note
            ? ` (dựa trên ${payload.reference_income_note}: ${formatVnd(payload.reference_income)})`
            : '';
          resBox.textContent =
            `Giảm ${payload.reduce_percent}% danh mục ${payload.category}: tiết kiệm ${formatVnd(payload.reduction)}, ` +
            `ước tính chi sau điều chỉnh ${formatVnd(payload.adjusted_estimated_total)}, ` +
            `dư dự kiến ${formatVnd(payload.estimated_balance)}${incomeRef}.` +
            (payload.note ? ` (${payload.note})` : '');
        }
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  // Admin Console events
  document.getElementById('refreshAdminBtn')?.addEventListener('click', refreshAdminConsole);
  const triggerAdminLogFilter = () => {
    const from = (document.getElementById('adminLogDateFrom')?.value || '').trim();
    const to = (document.getElementById('adminLogDateTo')?.value || '').trim();
    if (from && to && from > to) {
      setError('Ngày bắt đầu lọc nhật ký phải nhỏ hơn hoặc bằng ngày kết thúc.');
      return;
    }
    appState.pagination.adminAuditPage = 1;
    appState.pagination.adminErrorPage = 1;
    refreshAdminLoaders(['adminLogs']);
  };
  document.getElementById('adminLogSeverity')?.addEventListener('change', triggerAdminLogFilter);
  document.getElementById('adminLogDateFrom')?.addEventListener('change', triggerAdminLogFilter);
  document.getElementById('adminLogDateTo')?.addEventListener('change', triggerAdminLogFilter);
  document.getElementById('adminLogResetBtn')?.addEventListener('click', () => {
    const sevEl = document.getElementById('adminLogSeverity');
    const fromEl = document.getElementById('adminLogDateFrom');
    const toEl = document.getElementById('adminLogDateTo');
    if (sevEl) sevEl.value = '';
    if (fromEl) fromEl.value = '';
    if (toEl) toEl.value = '';
    appState.pagination.adminAuditPage = 1;
    appState.pagination.adminErrorPage = 1;
    refreshAdminLoaders(['adminLogs']);
  });

  document.getElementById('adminCreateUserForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'create_user';
    await withFormSubmitGuard(form, submitBtn, 'Đang tạo...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã tạo tài khoản mới.');
        await refreshAfterAdminMutation(['adminUsers'], ['adminSummary', 'adminLogs']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('adminCategoryForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'category';
    if (!values.category_id) delete values.category_id;
    else values.category_id = Number(values.category_id);
    await withFormSubmitGuard(form, submitBtn, 'Đang lưu...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        resetAdminCategoryForm();
        setSuccess('Đã lưu danh mục chuẩn.');
        await refreshAfterAdminMutation(['adminCategories'], ['adminSummary', 'adminLogs']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.getElementById('adminCatReset')?.addEventListener('click', () => {
    resetAdminCategoryForm();
  });

  document.getElementById('adminLabelForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    values.action = 'label';
    values.category_id = Number(values.category_id);
    await withFormSubmitGuard(form, submitBtn, 'Đang thêm...', async () => {
      try {
        await requestJson('api/admin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        });
        form.reset();
        setSuccess('Đã thêm nhãn huấn luyện chuẩn.');
        await refreshAfterAdminMutation(['adminLabels'], ['adminSummary', 'adminLogs']);
      } catch (error) {
        reportApiError(error);
      }
    });
  });

  document.querySelectorAll('.admin-retrain-btn').forEach((btn) => {
    btn.addEventListener('click', () => retrainModel(btn.dataset.model, btn));
  });

  document.getElementById('clearAlertHistoryBtn')?.addEventListener('click', () => {
    appState.notifications.history = [];
    renderAlertsCenter();
  });
}

export async function bootApp() {
  bindEvents();
  renderAlertsCenter();
  syncTopbarHeightVar();
  const topbarEl = document.querySelector('.app-topbar');
  if (topbarEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => syncTopbarHeightVar()).observe(topbarEl);
  }
  const currentMonth = localMonth();
  const today = localDate();
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('monthFilter', currentMonth);
  setVal('budgetMonth', currentMonth);
  setVal('transactionDate', today);
  setVal('transferDate', today);
  setVal('recurringDate', today);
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
      resizeCharts();
    }, 150);
  });

  try {
    const payload = await requestJson('api/auth.php?action=session');
    if (payload && payload.authenticated && payload.user) {
      await showApp(payload);
    } else {
      resetUiToLogin('');
      if (payload && payload.csrf_token) {
        appState.csrfToken = payload.csrf_token;
      }
    }
  } catch (error) {
    const message = error && error.isNetworkError
      ? error.message
      : 'Không thể kiểm tra phiên đăng nhập với máy chủ. Vui lòng thử lại.';
    resetUiToLogin(message, 'warning');
  }
}

if (typeof document !== 'undefined' && !globalThis.__FINGUARD_DISABLE_AUTO_BOOT__) {
  document.addEventListener('DOMContentLoaded', bootApp);
}
