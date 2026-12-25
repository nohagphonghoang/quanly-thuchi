import {
  appState,
  formatCompactVnd,
  formatVnd,
  hexToRgba,
  parseRgbChannels,
} from './state.js';
import { clearElement, setChartEmpty } from './ui.js';

export const chartInstances = {};

export function readCssToken(name, fallback = '') {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function getChartTheme(referenceEl = null) {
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

export function destroyCharts() {
  Object.values(chartInstances).forEach((chart) => {
    if (chart && typeof chart.destroy === 'function') chart.destroy();
  });
  Object.keys(chartInstances).forEach((key) => delete chartInstances[key]);
  ['trendLegend', 'donutLegend', 'budgetLegend', 'dailyLegend'].forEach(clearElement);
  const centerEl = document.getElementById('donutCenterLabel');
  if (centerEl) {
    centerEl.replaceChildren();
    centerEl.hidden = true;
  }
}

export function resizeCharts() {
  Object.values(chartInstances).forEach((chart) => {
    if (chart && typeof chart.resize === 'function') chart.resize();
  });
}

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

export function renderCharts(data) {
  const ChartCtor = typeof globalThis !== 'undefined' ? globalThis.Chart : undefined;
  if (typeof ChartCtor === 'undefined') {
    throw new Error('Không tải được Chart.js. Vui lòng tải lại trang.');
  }
  destroyCharts();
  const trendCanvas = document.getElementById('trendChart');
  const donutCanvas = document.getElementById('donutChart');
  const budgetCanvas = document.getElementById('budgetChart');
  const dailyCanvas = document.getElementById('dailyChart');

  const theme = getChartTheme(trendCanvas);
  const isCompactViewport = window.innerWidth <= 480;
  appState.lastChartCompact = isCompactViewport;
  const tickFontSize = isCompactViewport ? 10 : 12;
  const formatAxisVnd = (value) => (isCompactViewport ? formatCompactVnd(value) : formatVnd(value));

  ChartCtor.defaults.font.family = theme.font;
  ChartCtor.defaults.font.size = tickFontSize;
  ChartCtor.defaults.color = theme.axis;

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
  if (hasTrend && trendCanvas) {
    chartInstances.trend = new ChartCtor(trendCanvas, {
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
  if (hasCategories && donutCanvas) {
    const donutTheme = getChartTheme(donutCanvas);
    const activeRows = data.categories.filter((row) => Number(row.total) > 0);
    const sliceColors = activeRows.map((_, idx) => donutTheme.palette[idx % donutTheme.palette.length]);
    const grandTotal = activeRows.reduce((sum, r) => sum + Number(r.total), 0);

    chartInstances.donut = new ChartCtor(donutCanvas, {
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
  if (hasBudgets && budgetCanvas) {
    const budgetMeta = data.budgets.map((row) => {
      const limit = Number(row.limit_amount);
      const actual = Number(row.actual_amount);
      const zeroExceeded = limit <= 0 && actual > 0;
      const pct = limit > 0 ? Number((actual / limit * 100).toFixed(1)) : (zeroExceeded ? 100 : 0);
      return { limit, actual, zeroExceeded, pct };
    });
    chartInstances.budget = new ChartCtor(budgetCanvas, {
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
  if (hasDaily && dailyCanvas) {
    const incomeGradient = createAreaGradient(dailyCanvas, theme.income, 0.28, 0.01);
    const expenseGradient = createAreaGradient(dailyCanvas, theme.expense, 0.26, 0.01);

    chartInstances.daily = new ChartCtor(dailyCanvas, {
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
