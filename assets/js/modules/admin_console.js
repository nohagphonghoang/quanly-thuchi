import {
  ADMIN_SECTION_LOADERS,
  METRIC_LABELS,
  appState,
  formatAuditDetails,
  formatMetricValue,
  formatMetricsSummary,
  formatVnd,
  getNeededLoadersForSection,
  markLoaderFresh,
  markLoadersStale,
} from './state.js';
import {
  beginLoaderRequest,
  isLatestLoaderRequest,
  requestJson,
} from './api.js';
import {
  applyResponsiveTableLabels,
  confirmAction,
  renderPagination,
  renderTableEmptyState,
  renderTableErrorState,
  renderTableSkeleton,
  reportApiError,
  setSuccess,
  statusBadge,
  withButtonLoading,
} from './ui.js';

export function resetAdminCategoryForm() {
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

export async function loadAdminSummary() {
  const seq = beginLoaderRequest('adminSummary');
  const payload = await requestJson('api/admin.php?action=summary');
  if (!isLatestLoaderRequest('adminSummary', seq)) return;

  const s = payload.summary;
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('adminKpiUsers', s.users);
  setText('adminKpiActive', s.active_users);
  setText('adminKpiTx30d', s.transactions_30d);
  setText('adminKpiAnom', s.pending_anomalies);
  setText('adminKpiErrors', s.import_errors);
  setText('adminKpiLabels', s.system_labels);

  const catBody = document.getElementById('adminCategoryTotalsRows');
  if (catBody) {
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
  }

  const modelBody = document.getElementById('adminModelRows');
  if (modelBody) {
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
  markLoaderFresh('adminSummary');
}

export async function loadAdminUsers() {
  const seq = beginLoaderRequest('adminUsers');
  const payload = await requestJson('api/admin.php?action=users');
  if (!isLatestLoaderRequest('adminUsers', seq)) return;

  const body = document.getElementById('adminUsersRows');
  if (body) {
    body.replaceChildren();
    if (!payload.users.length) {
      renderTableEmptyState(body, 7, 'bi-people', 'Chưa có tài khoản nào', 'Tạo tài khoản mới ở biểu mẫu bên trên.');
    } else {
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
  }
  markLoaderFresh('adminUsers');
}

export async function updateAdminUser(userId, role, isActive, triggerEl = null) {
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
      await refreshAfterAdminMutation(['adminUsers'], ['adminSummary', 'adminLogs']);
    } catch (error) {
      reportApiError(error);
      if (!error.isAuthExpired) {
        await refreshAdminLoaders(['adminUsers']);
      }
    }
  };
  if (isButton) {
    await withButtonLoading(triggerEl, 'Đang lưu...', run, `admin-update-user:${userId}`);
  } else {
    try {
      await run();
    } finally {
      if (triggerEl) triggerEl.disabled = false;
    }
  }
}

export async function deleteAdminUser(userId, email, triggerBtn = null) {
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
      await refreshAfterAdminMutation(['adminUsers'], ['adminSummary', 'adminLogs']);
    } catch (error) {
      reportApiError(error);
    }
  }, `admin-delete-user:${userId}`);
}

export async function loadAdminCategories() {
  const seq = beginLoaderRequest('adminCategories');
  const payload = await requestJson('api/admin.php?action=categories');
  if (!isLatestLoaderRequest('adminCategories', seq)) return;

  const body = document.getElementById('adminCategoriesRows');
  const labelCatSel = document.getElementById('adminLabelCategory');
  if (body) body.replaceChildren();
  if (labelCatSel) labelCatSel.replaceChildren();

  if (!payload.categories.length) {
    if (body) {
      renderTableEmptyState(body, 4, 'bi-tags', 'Chưa có danh mục chuẩn', 'Thêm danh mục chuẩn toàn hệ thống ở biểu mẫu bên trên.');
    }
  } else {
    payload.categories.forEach((c) => {
      if (labelCatSel) {
        const opt = document.createElement('option');
        opt.value = c.category_id;
        opt.textContent = `${c.name} (${c.category_type})`;
        labelCatSel.append(opt);
      }

      if (!body) return;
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
        const idInput = document.getElementById('adminCatId');
        const nameInput = document.getElementById('adminCatName');
        const typeInput = document.getElementById('adminCatType');
        if (idInput) idInput.value = c.category_id;
        if (nameInput) nameInput.value = c.name;
        if (typeInput) typeInput.value = c.category_type;
        const hint = document.getElementById('adminCatModeHint');
        if (hint) {
          hint.textContent = `Đang chỉnh sửa danh mục #${c.category_id} ("${c.name}") — bấm "Hủy sửa" để quay lại thêm mới.`;
          hint.classList.remove('d-none');
        }
        const submitBtn = document.getElementById('adminCatSubmitBtn');
        if (submitBtn) submitBtn.textContent = 'Cập nhật danh mục';
        nameInput?.focus();
        document.getElementById('adminCategoryForm')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
            const idInput = document.getElementById('adminCatId');
            if (idInput && String(idInput.value) === String(c.category_id)) {
              resetAdminCategoryForm();
            }
            setSuccess('Đã xóa danh mục chuẩn.');
            await refreshAfterAdminMutation(['adminCategories'], ['adminSummary', 'adminLogs']);
          } catch (error) {
            reportApiError(error);
          }
        }, `admin-delete-cat:${c.category_id}`);
      });
      act.append(editBtn, delBtn);
    });
    if (body) applyResponsiveTableLabels(body);
  }
  markLoaderFresh('adminCategories');
}

export async function loadAdminLabels() {
  const seq = beginLoaderRequest('adminLabels');
  const payload = await requestJson('api/admin.php?action=labels');
  if (!isLatestLoaderRequest('adminLabels', seq)) return;

  const body = document.getElementById('adminLabelsRows');
  if (body) {
    body.replaceChildren();
    if (!payload.labels.length) {
      renderTableEmptyState(body, 5, 'bi-cpu', 'Chưa có nhãn huấn luyện chuẩn', 'Thêm mô tả mẫu gắn danh mục chuẩn để cải thiện mô hình phân loại.');
    } else {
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
              await refreshAfterAdminMutation(['adminLabels'], ['adminSummary', 'adminLogs']);
            } catch (error) {
              reportApiError(error);
            }
          }, `admin-delete-label:${l.label_id}`);
        });
        act.append(delBtn);
      });
      applyResponsiveTableLabels(body);
    }
  }
  markLoaderFresh('adminLabels');
}

export async function loadAdminLogs() {
  const seq = beginLoaderRequest('adminLogs');
  const severity = document.getElementById('adminLogSeverity')?.value || '';
  const dateFrom = (document.getElementById('adminLogDateFrom')?.value || '').trim();
  const dateTo = (document.getElementById('adminLogDateTo')?.value || '').trim();
  const params = new URLSearchParams({
    action: 'logs',
    per_page: String(appState.pagination.adminLogPerPage),
    audit_page: String(appState.pagination.adminAuditPage),
    error_page: String(appState.pagination.adminErrorPage),
  });
  if (severity) params.set('severity', severity);
  if (dateFrom) params.set('date_from', dateFrom);
  if (dateTo) params.set('date_to', dateTo);

  const payload = await requestJson(`api/admin.php?${params.toString()}`);
  if (!isLatestLoaderRequest('adminLogs', seq)) return;

  if (payload.audit_pagination && payload.audit_pagination.page) {
    appState.pagination.adminAuditPage = Number(payload.audit_pagination.page);
  }
  if (payload.error_pagination && payload.error_pagination.page) {
    appState.pagination.adminErrorPage = Number(payload.error_pagination.page);
  }

  const errBody = document.getElementById('adminErrorLogsRows');
  if (errBody) {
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
  }
  renderPagination(
    'adminErrorLogsPagination',
    payload.error_pagination || { page: 1, per_page: appState.pagination.adminLogPerPage, total: payload.errors.length, total_pages: 1 },
    (nextPage) => {
      appState.pagination.adminErrorPage = nextPage;
      refreshAdminLoaders(['adminLogs']);
    },
    'bản ghi lỗi'
  );

  const auditBody = document.getElementById('adminAuditLogsRows');
  if (auditBody) {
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
  renderPagination(
    'adminAuditLogsPagination',
    payload.audit_pagination || { page: 1, per_page: appState.pagination.adminLogPerPage, total: payload.audit.length, total_pages: 1 },
    (nextPage) => {
      appState.pagination.adminAuditPage = nextPage;
      refreshAdminLoaders(['adminLogs']);
    },
    'nhật ký'
  );
  markLoaderFresh('adminLogs');
}

export async function retrainModel(modelType, triggerBtn = null) {
  const card = document.getElementById('adminRetrainCard');
  if (card) {
    card.classList.remove('d-none');
    card.textContent = `Đang chạy đánh giá mô hình ${modelType} trên dữ liệu thực tế...`;
  }
  await withButtonLoading(triggerBtn, 'Đang đánh giá...', async () => {
    try {
      const payload = await requestJson('api/admin.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retrain', model_type: modelType }),
        timeoutMs: 60000,
      });
      if (card) {
        card.replaceChildren();
        const heading = document.createElement('div');
        heading.className = 'fw-bold mb-2';
        heading.textContent = `Kết quả đánh giá ${modelType} — phiên bản ${payload.version}`;
        card.append(heading);

        const grid = document.createElement('div');
        grid.className = 'd-flex flex-wrap gap-2';
        Object.entries(payload.metrics || {}).forEach(([key, val]) => {
          if (key === 'limitation' || key === 'per_class' || key === 'underrepresented_classes' || val === null || val === '') return;
          if (typeof val === 'object') return;
          const pill = document.createElement('span');
          pill.className = 'status-badge status-neutral';
          pill.textContent = `${METRIC_LABELS[key] || key}: ${formatMetricValue(key, val)}`;
          grid.append(pill);
        });
        card.append(grid);
        if (Array.isArray(payload.metrics?.per_class) && payload.metrics.per_class.length) {
          const tableWrap = document.createElement('div');
          tableWrap.className = 'table-responsive mt-3';
          const table = document.createElement('table');
          table.className = 'table table-sm align-middle mb-0';
          const thead = document.createElement('thead');
          const headRow = thead.insertRow();
          ['Danh mục', 'Mẫu', 'Precision', 'Recall', 'F1'].forEach((label, idx) => {
            const th = document.createElement('th');
            if (idx > 0) th.className = 'text-end';
            th.textContent = label;
            headRow.append(th);
          });
          const tbody = document.createElement('tbody');
          payload.metrics.per_class.forEach((clsRow) => {
            const tr = tbody.insertRow();
            tr.insertCell().textContent = clsRow.category;
            const sup = tr.insertCell();
            sup.className = 'text-end';
            sup.textContent = String(clsRow.support);
            ['precision', 'recall', 'f1'].forEach((metricKey) => {
              const td = tr.insertCell();
              td.className = 'text-end';
              td.textContent = `${(Number(clsRow[metricKey] || 0) * 100).toFixed(1)}%`;
            });
          });
          table.append(thead, tbody);
          tableWrap.append(table);
          card.append(tableWrap);
        }
        if (payload.metrics && payload.metrics.limitation) {
          const lim = document.createElement('div');
          lim.className = 'small text-secondary mt-2';
          lim.textContent = `Giới hạn: ${payload.metrics.limitation}`;
          card.append(lim);
        }
      }
      setSuccess(`Đã hoàn tất đánh giá mô hình ${modelType} (${payload.version}).`);
      await refreshAfterAdminMutation([], ['adminSummary', 'adminLogs']);
    } catch (error) {
      if (card && !error.isAuthExpired) {
        card.textContent = `Lỗi: ${error.message}`;
      }
      reportApiError(error);
    }
  }, `admin-retrain:${modelType}`);
}

const ADMIN_LOADER_MAP = {
  adminSummary: {
    fn: loadAdminSummary,
    skeletons: [
      { tbodyId: 'adminCategoryTotalsRows', cols: 3, rows: 2 },
      { tbodyId: 'adminModelRows', cols: 4, rows: 2 },
    ],
  },
  adminUsers: { fn: loadAdminUsers, skeletons: [{ tbodyId: 'adminUsersRows', cols: 7, rows: 3 }] },
  adminCategories: { fn: loadAdminCategories, skeletons: [{ tbodyId: 'adminCategoriesRows', cols: 4, rows: 2 }] },
  adminLabels: { fn: loadAdminLabels, skeletons: [{ tbodyId: 'adminLabelsRows', cols: 5, rows: 2 }] },
  adminLogs: {
    fn: loadAdminLogs,
    skeletons: [
      { tbodyId: 'adminErrorLogsRows', cols: 4, rows: 2 },
      { tbodyId: 'adminAuditLogsRows', cols: 6, rows: 3 },
    ],
  },
};

export async function refreshAdminLoaders(keys = []) {
  const uniqueKeys = [...new Set(keys)].filter((key) => ADMIN_LOADER_MAP[key]);
  if (!uniqueKeys.length) return;

  uniqueKeys.forEach((key) => {
    ADMIN_LOADER_MAP[key].skeletons.forEach(({ tbodyId, cols, rows }) => {
      renderTableSkeleton(tbodyId, cols, rows);
    });
  });

  const results = await Promise.allSettled(uniqueKeys.map((key) => ADMIN_LOADER_MAP[key].fn()));
  let firstError = null;
  results.forEach((res, idx) => {
    if (res.status === 'rejected') {
      const key = uniqueKeys[idx];
      const err = res.reason;
      if (!firstError && err && !err.isAuthExpired) {
        firstError = err;
      }
      if (!err || !err.isAuthExpired) {
        ADMIN_LOADER_MAP[key].skeletons.forEach(({ tbodyId, cols }) => {
          renderTableErrorState(tbodyId, cols, err?.message, () => refreshAdminLoaders([key]));
        });
      }
    }
  });

  if (firstError) {
    reportApiError(firstError);
  }
}

export async function refreshAfterAdminMutation(immediateKeys = [], staleKeys = []) {
  const activeRequired = ADMIN_SECTION_LOADERS[appState.activeSection] || [];
  const nextImmediate = new Set(immediateKeys);
  const deferredStale = [];

  staleKeys.forEach((key) => {
    if (nextImmediate.has(key)) return;
    if (activeRequired.includes(key)) {
      nextImmediate.add(key);
    } else {
      deferredStale.push(key);
    }
  });

  markLoadersStale(deferredStale);
  await refreshAdminLoaders([...nextImmediate]);
}

export async function ensureAdminSectionFresh(sectionKey) {
  const needed = getNeededLoadersForSection(sectionKey);
  if (!needed.length) return;
  await refreshAdminLoaders(needed);
}

export async function refreshAdminConsole() {
  const refreshBtn = document.getElementById('refreshAdminBtn');
  const activeSection = appState.activeSection || 'adminOverview';
  const activeLoaders = ADMIN_SECTION_LOADERS[activeSection] || ['adminSummary'];
  const allAdminKeys = Object.keys(ADMIN_LOADER_MAP);
  const otherKeys = allAdminKeys.filter((k) => !activeLoaders.includes(k));
  markLoadersStale(otherKeys);

  await withButtonLoading(refreshBtn, 'Đang làm mới...', async () => {
    await refreshAdminLoaders(activeLoaders);
  }, 'admin-refresh');
}
