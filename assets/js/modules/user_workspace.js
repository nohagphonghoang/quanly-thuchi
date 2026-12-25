import {
  MONTH_SCOPED_LOADERS,
  USER_SECTION_LOADERS,
  appState,
  classifyInsightSeverity,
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
  TOAST_DEFAULT_DURATION_MS,
  applyResponsiveTableLabels,
  confirmAction,
  createEmptyStateNode,
  getModalInstance,
  renderAlertsCenter,
  renderPagination,
  renderTableEmptyState,
  renderTableErrorState,
  renderTableSkeleton,
  reportApiError,
  setError,
  setSuccess,
  showToast,
  statusBadge,
  withButtonLoading,
  withFormSubmitGuard,
} from './ui.js';
import { renderCharts } from './charts.js';

export function updateExportLinks() {
  const monthInput = document.getElementById('monthFilter');
  const dateFromInput = document.getElementById('dateFromFilter');
  const dateToInput = document.getElementById('dateToFilter');
  const month = monthInput ? monthInput.value : '';
  const dateFrom = dateFromInput ? dateFromInput.value.trim() : '';
  const dateTo = dateToInput ? dateToInput.value.trim() : '';

  const query = new URLSearchParams();
  if (dateFrom || dateTo) {
    if (dateFrom) query.set('date_from', dateFrom);
    if (dateTo) query.set('date_to', dateTo);
  } else if (month) {
    query.set('month', month);
  }
  const suffix = query.toString() ? `&${query.toString()}` : '';
  const csvLink = document.getElementById('exportCsvLink');
  const jsonLink = document.getElementById('exportJsonLink');
  if (csvLink) csvLink.href = `api/export.php?format=csv${suffix}`;
  if (jsonLink) jsonLink.href = `api/export.php?format=json${suffix}`;
}

export function renderInsights(insights) {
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

export async function loadDashboard() {
  const seq = beginLoaderRequest('dashboard');
  const month = document.getElementById('monthFilter')?.value || '';
  const data = await requestJson(`api/dashboard_stats.php?action=refresh&month=${encodeURIComponent(month)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    timeoutMs: 45000,
  });
  if (!isLatestLoaderRequest('dashboard', seq)) return;

  appState.lastDashboardData = data;
  const kpiThu = document.getElementById('kpiThu');
  const kpiChi = document.getElementById('kpiChi');
  const kpiDu = document.getElementById('kpiDu');
  const kpiWalletBalance = document.getElementById('kpiWalletBalance');
  const kpiSave = document.getElementById('kpiSave');
  if (kpiThu) kpiThu.textContent = formatVnd(data.kpi.total_income);
  if (kpiChi) kpiChi.textContent = formatVnd(data.kpi.total_expense);
  if (kpiDu) kpiDu.textContent = formatVnd(data.kpi.net_balance);
  if (kpiWalletBalance) kpiWalletBalance.textContent = `Tổng số dư ví: ${formatVnd(data.kpi.total_wallet_balance)}`;
  if (kpiSave) kpiSave.textContent = `${data.kpi.savings_rate}%`;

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
  markLoaderFresh('dashboard');
}

export async function loadForecast() {
  const seq = beginLoaderRequest('forecast');
  const month = document.getElementById('monthFilter')?.value || '';
  const data = await requestJson(`api/forecast.php?action=refresh&month=${encodeURIComponent(month)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    timeoutMs: 45000,
  });
  if (!isLatestLoaderRequest('forecast', seq)) return;

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('kpiForecast', formatVnd(data.next_month.total));
  setText(
    'kpiForecastConfidence',
    `${formatVnd(data.next_month.min_amount)} – ${formatVnd(data.next_month.max_amount)} • ${(Number(data.next_month.confidence) * 100).toFixed(1)}%`
  );
  setText('fcAlreadySpent', formatVnd(data.this_month.already_spent));
  setText('fcRemaining', formatVnd(data.this_month.remaining_expected));
  setText('fcEstimated', formatVnd(data.this_month.estimated_total));
  setText('fcStatusBadge', `Trạng thái: ${data.this_month.status}`);
  setText('fcNextTotal', formatVnd(data.next_month.total));
  setText(
    'fcNextRange',
    `Khoảng ${formatVnd(data.next_month.min_amount)}–${formatVnd(data.next_month.max_amount)} (${(Number(data.next_month.confidence) * 100).toFixed(1)}%)`
  );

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
  if (body) {
    body.replaceChildren();
    const layerLabels = { fixed: 'Cố định', variable: 'Biến đổi', seasonal: 'Mùa vụ' };
    if (!data.next_month.items.length) {
      renderTableEmptyState(body, 7, 'bi-stars', 'Chưa đủ dữ liệu dự báo tháng tới', 'Hãy ghi nhận thêm giao dịch hoặc tạo khoản chi định kỳ để hệ thống ước tính chính xác hơn.');
    } else {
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
  }
  markLoaderFresh('forecast');
}

export async function loadAnomalies() {
  const seq = beginLoaderRequest('anomalies');
  const payload = await requestJson('api/anomaly.php');
  if (!isLatestLoaderRequest('anomalies', seq)) return;

  const body = document.getElementById('anomalyRows');
  if (body) {
    body.replaceChildren();
    if (!payload.alerts.length) {
      renderTableEmptyState(body, 5, 'bi-shield-check', 'Chưa có cảnh báo bất thường', 'Chi tiêu của bạn đang ổn định, không phát hiện giao dịch đột biến.');
    } else {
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
  }
  markLoaderFresh('anomalies');
}

export async function sendAnomalyFeedback(alertId, feedback, triggerBtn = null) {
  await withButtonLoading(triggerBtn, 'Đang lưu...', async () => {
    try {
      await requestJson('api/anomaly.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alert_id: alertId, feedback }),
      });
      setSuccess('Đã ghi nhận phản hồi cảnh báo.');
      await refreshAfterUserMutation(['anomalies'], ['dashboard']);
    } catch (error) {
      reportApiError(error);
    }
  }, `anomaly-feedback:${alertId}`);
}

export function renderTagPicker(containerId, selectedIds = []) {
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

export function getSelectedTagIds(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return [];
  return Array.from(container.querySelectorAll('input[type="checkbox"]:checked'))
    .map((input) => Number(input.value))
    .filter((id) => Number.isInteger(id) && id > 0);
}

export function openEditTransactionModal(tx) {
  const editTxId = document.getElementById('editTxId');
  const editTxDate = document.getElementById('editTxDate');
  const editTxType = document.getElementById('editTxType');
  const walletSel = document.getElementById('editTxWallet');
  const editTxAmount = document.getElementById('editTxAmount');
  const editTxCategory = document.getElementById('editTxCategory');
  const editTxDesc = document.getElementById('editTxDesc');
  if (!editTxId || !walletSel) return;

  editTxId.value = tx.transaction_id;
  if (editTxDate) editTxDate.value = tx.transaction_date;
  if (editTxType) editTxType.value = tx.transaction_type;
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
  if (editTxAmount) editTxAmount.value = tx.amount;
  if (editTxCategory) editTxCategory.value = tx.category_name || '';
  if (editTxDesc) editTxDesc.value = tx.description;
  const selectedIds = Array.isArray(tx.tags) ? tx.tags.map((t) => Number(t.tag_id)) : [];
  renderTagPicker('editTxTagsContainer', selectedIds);
  getModalInstance('editTransactionModal')?.show();
}

export async function deleteTransaction(transactionId, triggerBtn = null) {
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
      await refreshAfterUserMutation(['transactions', 'wallets'], ['dashboard', 'forecast', 'anomalies']);
    } catch (error) {
      reportApiError(error);
    }
  }, `delete-tx:${transactionId}`);
}

export function renderReconciliation(invoices, candidates) {
  const body = document.getElementById('invoiceRows');
  if (!body) return;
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

export async function reconcileInvoice(invoiceId, transactionId, triggerBtn = null) {
  await withButtonLoading(triggerBtn, 'Đang lưu...', async () => {
    try {
      await requestJson('api/transactions.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reconcile', invoice_id: invoiceId, transaction_id: transactionId }),
      });
      setSuccess('Đã cập nhật trạng thái đối soát hóa đơn.');
      await refreshUserLoaders(['transactions']);
    } catch (error) {
      reportApiError(error);
    }
  }, `reconcile-invoice:${invoiceId}`);
}

export async function loadTransactions() {
  const seq = beginLoaderRequest('transactions');
  const month = document.getElementById('monthFilter')?.value || '';
  const dateFrom = (document.getElementById('dateFromFilter')?.value || '').trim();
  const dateTo = (document.getElementById('dateToFilter')?.value || '').trim();
  const type = document.getElementById('typeFilter')?.value || '';
  const tagId = document.getElementById('tagFilter')?.value || '';
  const query = (document.getElementById('searchFilter')?.value || '').trim();
  const params = new URLSearchParams();
  if (dateFrom || dateTo) {
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
  } else if (month) {
    params.set('month', month);
  }
  if (type) params.set('type', type);
  if (tagId) params.set('tag_id', tagId);
  if (query) params.set('q', query);
  params.set('page', String(appState.pagination.txPage));
  params.set('per_page', String(appState.pagination.txPerPage));
  params.set('invoice_page', String(appState.pagination.invoicePage));
  params.set('invoice_per_page', String(appState.pagination.invoicePerPage));

  const payload = await requestJson(`api/transactions.php?${params.toString()}`);
  if (!isLatestLoaderRequest('transactions', seq)) return;

  if (payload.pagination && payload.pagination.page) {
    appState.pagination.txPage = Number(payload.pagination.page);
  }
  if (payload.invoice_pagination && payload.invoice_pagination.page) {
    appState.pagination.invoicePage = Number(payload.invoice_pagination.page);
  }

  const summaryEl = document.getElementById('txListSummary');
  if (summaryEl) {
    const totalTx = Number(payload.pagination?.total ?? payload.transactions.length);
    if (dateFrom || dateTo) {
      summaryEl.textContent = `Đang lọc theo khoảng ngày ${dateFrom || '...'} → ${dateTo || '...'} (${totalTx} giao dịch).`;
    } else {
      summaryEl.textContent = `Tổng ${totalTx} giao dịch khớp bộ lọc trong kỳ ${month || 'hiện tại'}.`;
    }
  }

  const body = document.getElementById('transactionRows');
  if (body) {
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
  }
  renderPagination(
    'transactionsPagination',
    payload.pagination || { page: 1, per_page: appState.pagination.txPerPage, total: payload.transactions.length, total_pages: 1 },
    (nextPage) => {
      appState.pagination.txPage = nextPage;
      refreshUserLoaders(['transactions']);
    },
    'giao dịch'
  );
  renderReconciliation(payload.invoices || [], payload.reconcile_candidates || []);
  renderPagination(
    'invoicesPagination',
    payload.invoice_pagination || { page: 1, per_page: appState.pagination.invoicePerPage, total: (payload.invoices || []).length, total_pages: 1 },
    (nextPage) => {
      appState.pagination.invoicePage = nextPage;
      refreshUserLoaders(['transactions']);
    },
    'hóa đơn'
  );
  markLoaderFresh('transactions');
}

export function populateWalletSelects(wallets) {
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

export async function loadWallets() {
  const seq = beginLoaderRequest('wallets');
  const walletsRes = await requestJson('api/resources.php?resource=wallets');
  if (!isLatestLoaderRequest('wallets', seq)) return;

  const wallets = walletsRes.wallets || [];
  populateWalletSelects(wallets);

  const walletTypeMeta = {
    cash: { label: 'Tiền mặt', icon: 'bi-cash-stack' },
    bank: { label: 'Ngân hàng', icon: 'bi-bank' },
    ewallet: { label: 'Ví điện tử', icon: 'bi-phone' },
    other: { label: 'Khác', icon: 'bi-wallet2' },
  };
  const walletGrid = document.getElementById('walletCardsGrid');
  if (walletGrid) {
    walletGrid.replaceChildren();
    if (!wallets.length) {
      const emptyCol = document.createElement('div');
      emptyCol.className = 'wallet-grid-empty';
      emptyCol.append(createEmptyStateNode('bi-wallet2', 'Chưa có ví nào', 'Tạo ví Tiền mặt, Ngân hàng hoặc Ví điện tử ở biểu mẫu bên dưới để bắt đầu theo dõi số dư.', false));
      walletGrid.append(emptyCol);
    }
    wallets.forEach((w) => {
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
  }
  markLoaderFresh('wallets');
}

export function populateCategorySelects(categories) {
  appState.categories = categories;
  const datalist = document.getElementById('categoryDatalist');
  if (datalist) {
    datalist.replaceChildren();
    categories.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.name;
      datalist.append(opt);
    });
  }

  const budgetSel = document.getElementById('budgetCategory');
  const recSel = document.getElementById('recurringCategory');
  const simSel = document.getElementById('simulationCategory');
  [budgetSel, recSel, simSel].forEach((sel) => {
    if (sel) sel.replaceChildren();
  });

  if (recSel) {
    const recEmpty = document.createElement('option');
    recEmpty.value = '';
    recEmpty.textContent = 'Danh mục (tùy chọn)';
    recSel.append(recEmpty);
  }

  categories.filter((c) => c.category_type !== 'Thu').forEach((c) => {
    if (budgetSel) {
      const o1 = document.createElement('option');
      o1.value = c.category_id;
      o1.textContent = c.name;
      budgetSel.append(o1);
    }
    if (recSel) {
      const o2 = document.createElement('option');
      o2.value = c.category_id;
      o2.textContent = c.name;
      recSel.append(o2);
    }
    if (simSel) {
      const o3 = document.createElement('option');
      o3.value = c.name;
      o3.textContent = c.name;
      simSel.append(o3);
    }
  });
}

export async function loadCategories() {
  const seq = beginLoaderRequest('categories');
  const catsRes = await requestJson('api/resources.php?resource=categories');
  if (!isLatestLoaderRequest('categories', seq)) return;

  const categories = catsRes.categories || [];
  populateCategorySelects(categories);

  const catBody = document.getElementById('userCategoryRows');
  if (catBody) {
    catBody.replaceChildren();
    if (!categories.length) {
      renderTableEmptyState(catBody, 4, 'bi-tags', 'Chưa có danh mục', 'Thêm danh mục cá nhân để phân loại giao dịch chính xác hơn.');
    } else {
      categories.forEach((c) => {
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
  }
  markLoaderFresh('categories');
}

export async function loadBudgets() {
  const seq = beginLoaderRequest('budgets');
  const budgetsRes = await requestJson('api/resources.php?resource=budgets');
  if (!isLatestLoaderRequest('budgets', seq)) return;

  const budgets = budgetsRes.budgets || [];
  const budgetBody = document.getElementById('budgetRows');
  if (budgetBody) {
    budgetBody.replaceChildren();
    if (!budgets.length) {
      renderTableEmptyState(budgetBody, 4, 'bi-sliders', 'Chưa có hạn mức ngân sách', 'Đặt hạn mức tháng cho từng danh mục để hệ thống cảnh báo khi sắp vượt chi.');
    } else {
      budgets.forEach((b) => {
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
  }
  markLoaderFresh('budgets');
}

export async function executeRecurringRule(rule, triggerBtn = null) {
  const ok = await confirmAction(
    `Ghi nhận khoản chi định kỳ "${rule.name}" (${formatVnd(rule.amount)}) cho kỳ ${rule.next_run_date}? Ngày kỳ tiếp theo sẽ tự động được cập nhật.`,
    {
      title: 'Ghi nhận giao dịch định kỳ',
      confirmLabel: 'Ghi nhận kỳ này',
    }
  );
  if (!ok) return;

  await withButtonLoading(triggerBtn, 'Đang ghi...', async () => {
    try {
      const payload = await requestJson('api/resources.php?resource=recurring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'execute', rule_id: Number(rule.rule_id) }),
      });
      setSuccess(payload.message || 'Đã ghi nhận giao dịch định kỳ.');
      await refreshAfterUserMutation(['recurring'], ['transactions', 'wallets', 'dashboard', 'forecast', 'anomalies']);
    } catch (error) {
      reportApiError(error);
    }
  }, `execute-recurring:${rule.rule_id}`);
}

export async function executeDueRecurringRules(triggerBtn = null) {
  const ok = await confirmAction(
    'Ghi nhận toàn bộ các khoản chi định kỳ đã đến hạn tính đến hôm nay thành giao dịch chi thực tế? Các kỳ đã ghi nhận sẽ tự động bỏ qua để không tạo trùng.',
    {
      title: 'Ghi nhận các khoản định kỳ đến hạn',
      confirmLabel: 'Thực thi ngay',
    }
  );
  if (!ok) return;

  await withButtonLoading(triggerBtn, 'Đang xử lý...', async () => {
    try {
      const payload = await requestJson('api/resources.php?resource=recurring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'execute' }),
      });
      setSuccess(payload.message || 'Đã xử lý các khoản định kỳ đến hạn.');
      await refreshAfterUserMutation(['recurring'], ['transactions', 'wallets', 'dashboard', 'forecast', 'anomalies']);
    } catch (error) {
      reportApiError(error);
    }
  }, 'execute-recurring:due');
}

export async function loadRecurring() {
  const seq = beginLoaderRequest('recurring');
  const recRes = await requestJson('api/resources.php?resource=recurring');
  if (!isLatestLoaderRequest('recurring', seq)) return;

  const recurring = recRes.recurring || [];
  const dueCount = Number(recRes.due_count ?? recurring.filter((r) => Number(r.is_due) === 1).length);
  const runDueBtn = document.getElementById('runDueRecurringBtn');
  if (runDueBtn) {
    runDueBtn.disabled = dueCount <= 0;
    runDueBtn.replaceChildren();
    const icon = document.createElement('i');
    icon.className = 'bi bi-play-circle me-1';
    runDueBtn.append(icon, document.createTextNode(dueCount > 0 ? `Ghi nhận đến hạn (${dueCount})` : 'Ghi nhận đến hạn'));
    runDueBtn.title = dueCount > 0
      ? `Có ${dueCount} khoản định kỳ đến hạn cần ghi nhận`
      : 'Hiện chưa có khoản định kỳ nào đến hạn';
  }

  const freqLabels = { weekly: 'Hàng tuần', monthly: 'Hàng tháng', quarterly: 'Hàng quý', yearly: 'Hàng năm' };
  const recBody = document.getElementById('recurringRows');
  if (recBody) {
    recBody.replaceChildren();
    if (!recurring.length) {
      renderTableEmptyState(recBody, 5, 'bi-calendar-event', 'Chưa có khoản chi định kỳ', 'Khai báo tiền nhà, điện nước hoặc gói cước để mô hình dự báo cố định chính xác.');
    } else {
      recurring.forEach((r) => {
        const row = recBody.insertRow();
        const nameCell = row.insertCell();
        const titleRow = document.createElement('div');
        titleRow.className = 'd-flex flex-wrap align-items-center gap-1';
        const titleEl = document.createElement('span');
        titleEl.className = 'fw-semibold';
        titleEl.textContent = r.name;
        titleRow.append(titleEl);
        if (Number(r.is_due)) {
          const dueBadge = document.createElement('span');
          dueBadge.className = 'status-badge status-warning';
          dueBadge.textContent = 'Đến hạn';
          titleRow.append(dueBadge);
        }
        nameCell.append(titleRow);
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
        if (Number(r.is_active)) {
          const runBtn = document.createElement('button');
          runBtn.type = 'button';
          runBtn.className = 'btn btn-sm btn-outline-success me-1';
          runBtn.textContent = 'Ghi nhận';
          runBtn.addEventListener('click', () => executeRecurringRule(r, runBtn));
          act.append(runBtn);
        }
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
  }
  markLoaderFresh('recurring');
}

export async function loadGoals() {
  const seq = beginLoaderRequest('goals');
  const goalsRes = await requestJson('api/resources.php?resource=goals');
  if (!isLatestLoaderRequest('goals', seq)) return;

  const goals = goalsRes.goals || [];
  const goalBody = document.getElementById('goalRows');
  if (goalBody) {
    goalBody.replaceChildren();
    if (!goals.length) {
      renderTableEmptyState(goalBody, 5, 'bi-piggy-bank', 'Chưa có mục tiêu tiết kiệm', 'Tạo mục tiêu tích lũy để theo dõi tiến độ hoàn thành hàng tháng.');
    } else {
      goals.forEach((g) => {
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
  }
  markLoaderFresh('goals');
}

export function populateTagSelect(tags) {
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

export async function loadTags() {
  const seq = beginLoaderRequest('tags');
  const tagsRes = await requestJson('api/resources.php?resource=tags');
  if (!isLatestLoaderRequest('tags', seq)) return;

  appState.tags = tagsRes.tags || [];
  populateTagSelect(appState.tags);
  renderTagPicker('addTxTagsContainer', getSelectedTagIds('addTxTagsContainer'));

  const tagList = document.getElementById('tagList');
  if (tagList) {
    tagList.replaceChildren();
    if (!appState.tags.length) {
      tagList.append(createEmptyStateNode('bi-hash', 'Chưa có thẻ (tag) nào', 'Thêm tag ngắn như #cuoituan hoặc #congtac để gom nhóm chi tiêu.', true));
    } else {
      appState.tags.forEach((t) => {
        const chip = document.createElement('span');
        chip.className = 'tag-chip';
        const label = document.createElement('span');
        label.textContent = `#${t.name}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-close tag-chip-close';
        btn.setAttribute('aria-label', `Xóa tag ${t.name}`);
        btn.addEventListener('click', () => deletePlanningItem('tags', t.tag_id, `Xóa tag "${t.name}"?`, btn));
        chip.append(label, btn);
        tagList.append(chip);
      });
    }
  }
  markLoaderFresh('tags');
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

export function openEditResourceModal(resource, item) {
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

export async function restoreWallet(wallet, triggerBtn = null) {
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
      reportApiError(error);
    }
  }, `restore-wallet:${wallet.wallet_id}`);
}

export async function refreshAfterPlanningChange(resource, action = 'mutate') {
  if (resource === 'goals') {
    await refreshAfterUserMutation(['goals'], []);
  } else if (resource === 'tags') {
    const stale = action === 'create' ? [] : ['transactions'];
    await refreshAfterUserMutation(['tags'], stale);
  } else if (resource === 'categories') {
    const stale = action === 'create' ? [] : ['transactions', 'dashboard'];
    await refreshAfterUserMutation(['categories'], stale);
  } else if (resource === 'wallets') {
    await refreshAfterUserMutation(['wallets'], ['dashboard', 'transactions']);
  } else if (resource === 'recurring') {
    await refreshAfterUserMutation(['recurring'], ['forecast']);
  } else if (resource === 'budgets') {
    await refreshAfterUserMutation(['budgets'], ['dashboard', 'forecast']);
  } else {
    await refreshUserLoaders(USER_SECTION_LOADERS[appState.activeSection] || ['dashboard']);
  }
}

export async function deletePlanningItem(resource, id, confirmText, triggerBtn = null) {
  const ok = await confirmAction(confirmText, {
    title: 'Xác nhận xóa',
    confirmLabel: 'Xác nhận',
  });
  if (!ok) return;
  const isCloseBtn = triggerBtn && triggerBtn.classList.contains('btn-close');
  if (isCloseBtn) {
    if (triggerBtn.disabled) return;
    triggerBtn.disabled = true;
    try {
      const payload = await requestJson(`api/resources.php?resource=${encodeURIComponent(resource)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      setSuccess(payload.message || 'Đã xóa mục đã chọn.');
      await refreshAfterPlanningChange(resource, 'delete');
    } catch (error) {
      reportApiError(error);
    } finally {
      triggerBtn.disabled = false;
    }
    return;
  }

  await withButtonLoading(triggerBtn, 'Đang xóa...', async () => {
    try {
      const payload = await requestJson(`api/resources.php?resource=${encodeURIComponent(resource)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      setSuccess(payload.message || 'Đã xóa mục đã chọn.');
      await refreshAfterPlanningChange(resource, 'delete');
    } catch (error) {
      reportApiError(error);
    }
  }, `delete-${resource}:${id}`);
}

const USER_LOADER_MAP = {
  dashboard: { fn: loadDashboard, skeletons: [] },
  forecast: { fn: loadForecast, skeletons: [{ tbodyId: 'forecastRows', cols: 7, rows: 3 }] },
  anomalies: { fn: loadAnomalies, skeletons: [{ tbodyId: 'anomalyRows', cols: 5, rows: 2 }] },
  transactions: {
    fn: loadTransactions,
    skeletons: [
      { tbodyId: 'transactionRows', cols: 7, rows: 3 },
      { tbodyId: 'invoiceRows', cols: 6, rows: 2 },
    ],
  },
  wallets: { fn: loadWallets, skeletons: [] },
  categories: { fn: loadCategories, skeletons: [{ tbodyId: 'userCategoryRows', cols: 4, rows: 2 }] },
  budgets: { fn: loadBudgets, skeletons: [{ tbodyId: 'budgetRows', cols: 4, rows: 2 }] },
  recurring: { fn: loadRecurring, skeletons: [{ tbodyId: 'recurringRows', cols: 5, rows: 2 }] },
  goals: { fn: loadGoals, skeletons: [{ tbodyId: 'goalRows', cols: 5, rows: 2 }] },
  tags: { fn: loadTags, skeletons: [] },
};

export async function refreshUserLoaders(keys = []) {
  const uniqueKeys = [...new Set(keys)].filter((key) => USER_LOADER_MAP[key]);
  if (!uniqueKeys.length) return;

  uniqueKeys.forEach((key) => {
    USER_LOADER_MAP[key].skeletons.forEach(({ tbodyId, cols, rows }) => {
      renderTableSkeleton(tbodyId, cols, rows);
    });
  });

  const results = await Promise.allSettled(uniqueKeys.map((key) => USER_LOADER_MAP[key].fn()));
  let firstError = null;
  results.forEach((res, idx) => {
    if (res.status === 'rejected') {
      const key = uniqueKeys[idx];
      const err = res.reason;
      if (!firstError && err && !err.isAuthExpired) {
        firstError = err;
      }
      if (!err || !err.isAuthExpired) {
        USER_LOADER_MAP[key].skeletons.forEach(({ tbodyId, cols }) => {
          renderTableErrorState(tbodyId, cols, err?.message, () => refreshUserLoaders([key]));
        });
      }
    }
  });

  if (firstError) {
    reportApiError(firstError);
  }
}

export async function refreshAfterUserMutation(immediateKeys = [], staleKeys = []) {
  const activeRequired = USER_SECTION_LOADERS[appState.activeSection] || [];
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
  await refreshUserLoaders([...nextImmediate]);
}

export async function ensureUserSectionFresh(sectionKey) {
  const needed = getNeededLoadersForSection(sectionKey);
  if (!needed.length) return;
  await refreshUserLoaders(needed);
}

export async function handleMonthFilterChange() {
  appState.pagination.txPage = 1;
  appState.pagination.invoicePage = 1;
  updateExportLinks();
  markLoadersStale(MONTH_SCOPED_LOADERS);
  const activeRequired = USER_SECTION_LOADERS[appState.activeSection] || [];
  const immediate = MONTH_SCOPED_LOADERS.filter((key) => activeRequired.includes(key));
  if (immediate.length) {
    await refreshUserLoaders(immediate);
  }
}

export async function refreshUserWorkspace() {
  updateExportLinks();
  const activeSection = appState.activeSection || 'userOverview';
  const activeLoaders = USER_SECTION_LOADERS[activeSection] || ['dashboard', 'forecast'];
  await refreshUserLoaders(activeLoaders);
}

export async function submitUpload(form, endpoint, resultId, label, options = {}) {
  const {
    immediateRefresh = ['transactions', 'wallets'],
    staleRefresh = ['dashboard', 'forecast', 'anomalies'],
    timeoutMs = 60000,
  } = options;
  const result = document.getElementById(resultId);
  const submitBtn = form.querySelector('button[type="submit"]');
  await withFormSubmitGuard(form, submitBtn, 'Đang xử lý...', async () => {
    if (result) {
      result.textContent = 'Đang tải và xử lý...';
      result.className = 'small mt-3 text-secondary';
    }
    try {
      const payload = await requestJson(endpoint, {
        method: 'POST',
        body: new FormData(form),
        timeoutMs,
      });
      const details = payload.imported !== undefined
        ? `Đã nhập ${payload.imported} giao dịch${payload.skipped ? `, bỏ qua ${payload.skipped} dòng` : ''}.`
        : `Đã xử lý hóa đơn: ${payload.status === 'Matched' ? 'đã khớp' : (payload.status === 'Pending' ? 'chờ duyệt' : 'chưa khớp')}.`;
      if (result) {
        result.textContent = [details, ...(payload.warnings || [])].join(' ');
        result.className = 'small mt-3 text-success fw-medium';
      }
      form.reset();
      await refreshAfterUserMutation(immediateRefresh, staleRefresh);
    } catch (error) {
      if (result && !error.isAuthExpired) {
        result.textContent = `${label}: ${error.message}`;
        result.className = 'small mt-3 text-danger fw-medium';
      }
    }
  });
}
