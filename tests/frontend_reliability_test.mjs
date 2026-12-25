import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFileSync } from 'node:fs';

register(pathToFileURL(path.resolve('tests/esm_loader.mjs')).href);

globalThis.__FINGUARD_DISABLE_AUTO_BOOT__ = true;

class FakeClassList {
  constructor(initial = '') {
    this._set = new Set(String(initial).split(/\s+/).filter(Boolean));
  }
  add(...names) { names.forEach((n) => this._set.add(n)); }
  remove(...names) { names.forEach((n) => this._set.delete(n)); }
  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) { this._set.delete(name); return false; }
      this._set.add(name); return true;
    }
    if (force) { this._set.add(name); return true; }
    this._set.delete(name); return false;
  }
  contains(name) { return this._set.has(name); }
  toString() { return [...this._set].join(' '); }
}

class FakeStyle {
  constructor() { this._map = new Map(); }
  setProperty(k, v) { this._map.set(k, String(v)); }
  removeProperty(k) { this._map.delete(k); }
  getPropertyValue(k) { return this._map.get(k) || ''; }
}

class FakeElement {
  constructor(tagName = 'div', id = '') {
    this.tagName = String(tagName).toUpperCase();
    this.id = id;
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = new FakeStyle();
    this._classList = new FakeClassList();
    this._textContent = '';
    this._innerHTML = '';
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.type = '';
    this.name = '';
    this.href = '';
    this.title = '';
    this.colSpan = 1;
    this.checked = false;
    this.tabIndex = 0;
    this.offsetParent = {};
    this.options = [];
    this.rows = [];
    this.cells = [];
  }

  get classList() { return this._classList; }
  get className() { return this._classList.toString(); }
  set className(val) { this._classList = new FakeClassList(val); }

  get textContent() {
    if (this.children.length > 0 && !this._textContent) {
      return this.children.map((c) => c.textContent).join(' ');
    }
    return this._textContent;
  }
  set textContent(val) {
    this._textContent = String(val ?? '');
    this._innerHTML = this._textContent;
    this.children = [];
  }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(val) {
    this._innerHTML = String(val ?? '');
    this._textContent = this._innerHTML;
  }

  get firstElementChild() { return this.children[0] || null; }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === 'id') this.id = String(v);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  removeAttribute(k) { this.attributes.delete(k); }

  append(...nodes) {
    nodes.forEach((n) => {
      if (typeof n === 'string') {
        this._textContent += n;
        return;
      }
      if (!n) return;
      n.parentElement = this;
      this.children.push(n);
      if (this.tagName === 'SELECT' && n.tagName === 'OPTION') {
        this.options.push(n);
      }
    });
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.rows = [];
    this.options = [];
    this._textContent = '';
    this._innerHTML = '';
    this.append(...nodes);
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  insertRow() {
    const tr = new FakeElement('tr');
    tr.parentElement = this;
    this.rows.push(tr);
    this.children.push(tr);
    return tr;
  }

  insertCell() {
    const td = new FakeElement('td');
    td.parentElement = this;
    this.cells.push(td);
    this.children.push(td);
    return td;
  }

  addEventListener(type, fn, opts = {}) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((item) => item.fn !== fn));
  }

  dispatchEvent(event) {
    const evt = {
      type: event.type,
      key: event.key || '',
      shiftKey: Boolean(event.shiftKey),
      currentTarget: this,
      target: this,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
    };
    const list = [...(this.listeners.get(evt.type) || [])];
    list.forEach((entry) => {
      if (entry.once) this.removeEventListener(evt.type, entry.fn);
      entry.fn(evt);
    });
    return evt;
  }

  click() { return this.dispatchEvent({ type: 'click' }); }
  focus() { if (globalThis.document) globalThis.document.activeElement = this; }
  reset() { this.dispatchEvent({ type: 'reset' }); }
  scrollIntoView() {}
  getBoundingClientRect() { return { height: 64, width: 1200 }; }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (matchesSimpleSelector(cur, sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSimpleSelector(child, sel)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

function matchesSimpleSelector(el, selector) {
  if (!el || !selector) return false;
  return selector.split(',').some((part) => {
    const s = part.trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s === 'table') return el.tagName === 'TABLE';
    if (s === 'thead th') return el.tagName === 'TH';
    if (s === 'button[type="submit"]') return el.tagName === 'BUTTON' && el.type === 'submit';
    if (s === 'input[type="checkbox"]:checked') return el.tagName === 'INPUT' && el.type === 'checkbox' && el.checked;
    if (s.startsWith('[') && s.endsWith(']')) {
      const attr = s.slice(1, -1);
      if (attr.includes('=')) {
        const [k, rawV] = attr.split('=');
        return el.getAttribute(k) === rawV.replace(/^["']|["']$/g, '');
      }
      return el.getAttribute(attr) !== null;
    }
    if (s.startsWith('.')) {
      const classes = s.slice(1).split('.');
      return classes.every((c) => el.classList.contains(c));
    }
    return el.tagName === s.toUpperCase();
  });
}

function setupFakeDom() {
  const byId = new Map();
  const root = new FakeElement('html');
  const body = new FakeElement('body');
  root.append(body);

  const registerEl = (tag, id, className = '', attrs = {}) => {
    const el = new FakeElement(tag, id);
    if (className) el.className = className;
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    if (id) byId.set(id, el);
    body.append(el);
    return el;
  };

  // Core containers & auth
  registerEl('main', 'authPanel');
  registerEl('div', 'authAlert');
  registerEl('button', 'showLoginTabBtn', 'auth-tab-btn active');
  registerEl('button', 'showRegisterTabBtn', 'auth-tab-btn');
  const loginForm = registerEl('form', 'loginForm');
  const loginSubmitBtn = new FakeElement('button', 'loginSubmitBtn');
  loginSubmitBtn.type = 'submit';
  loginSubmitBtn.innerHTML = 'Đăng nhập';
  byId.set('loginSubmitBtn', loginSubmitBtn);
  loginForm.append(loginSubmitBtn);
  const registerForm = registerEl('form', 'registerForm');
  registerForm.hidden = true;
  const registerSubmitBtn = new FakeElement('button', 'registerSubmitBtn');
  registerSubmitBtn.type = 'submit';
  byId.set('registerSubmitBtn', registerSubmitBtn);
  registerForm.append(registerSubmitBtn);

  // App shell & navigation
  const appPanel = registerEl('div', 'appPanel');
  appPanel.hidden = true;
  registerEl('aside', 'appSidebar');
  registerEl('div', 'sidebarBackdrop');
  registerEl('button', 'mobileMenuBtn');
  registerEl('button', 'closeSidebarBtn');
  registerEl('button', 'accountButton');
  registerEl('button', 'logoutButton');
  registerEl('div', 'userSidebarNav');
  registerEl('div', 'adminSidebarNav');
  registerEl('div', 'userTopbarTools');
  registerEl('div', 'adminTopbarTools');
  registerEl('div', 'userWorkspace');
  registerEl('div', 'adminWorkspace');
  registerEl('header', '', 'app-topbar');
  registerEl('h1', 'topbarTitle');
  registerEl('p', 'topbarSubtitle');
  registerEl('div', 'errorBox');
  registerEl('div', 'successBox');
  registerEl('div', 'appToastStack');
  registerEl('span', 'alertsBellBadge');
  registerEl('div', 'alertsPanelBody');
  registerEl('button', 'clearAlertHistoryBtn');
  registerEl('span', 'currentUserName');
  registerEl('span', 'currentUserEmail');
  registerEl('span', 'currentUserRole');
  registerEl('span', 'userAvatar');
  registerEl('span', 'sidebarRoleSubtitle');
  registerEl('input', 'profileFullName');
  registerEl('input', 'monthFilter').value = '2026-12';
  registerEl('input', 'budgetMonth').value = '2026-12';
  registerEl('input', 'transactionDate');
  registerEl('input', 'transferDate');
  registerEl('input', 'recurringDate');
  registerEl('a', 'exportCsvLink');
  registerEl('a', 'exportJsonLink');
  registerEl('input', 'typeFilter');
  registerEl('select', 'tagFilter');
  registerEl('input', 'searchFilter');
  registerEl('input', 'dateFromFilter');
  registerEl('input', 'dateToFilter');
  registerEl('p', 'txListSummary');
  registerEl('button', 'runDueRecurringBtn').disabled = true;
  registerEl('div', 'transactionsPagination');
  registerEl('div', 'invoicesPagination');
  registerEl('select', 'adminLogSeverity');
  registerEl('input', 'adminLogDateFrom');
  registerEl('input', 'adminLogDateTo');
  registerEl('button', 'adminLogResetBtn');
  registerEl('div', 'adminErrorLogsPagination');
  registerEl('div', 'adminAuditLogsPagination');

  // Sections & sidebar links
  const sectionKeys = [
    'userOverview', 'userTransactions', 'userInvoices', 'userWallets', 'userPlanning', 'userForecastMl',
    'adminOverview', 'adminUsers', 'adminCategories', 'adminMl', 'adminLogs',
  ];
  sectionKeys.forEach((key) => {
    const sec = registerEl('section', `sec-${key}`, 'workspace-section');
    sec.hidden = key !== 'userOverview';
    const link = registerEl('button', '', 'sidebar-link', { 'data-section': key });
    link.textContent = key;
  });

  // Tables & KPIs
  [
    'kpiThu', 'kpiChi', 'kpiDu', 'kpiWalletBalance', 'kpiSave', 'kpiForecast', 'kpiForecastConfidence',
    'fcAlreadySpent', 'fcRemaining', 'fcEstimated', 'fcStatusBadge', 'fcNextTotal', 'fcNextRange',
    'olsComparison', 'simulationResult', 'adminRetrainCard', 'accountResult', 'csvResult', 'jsonResult', 'invoiceResult',
    'insightBox', 'forecastLimitations', 'walletCardsGrid', 'tagList', 'addTxTagsContainer', 'editTxTagsContainer',
    'adminKpiUsers', 'adminKpiActive', 'adminKpiTx30d', 'adminKpiAnom', 'adminKpiErrors', 'adminKpiLabels',
    'trendLegend', 'donutLegend', 'budgetLegend', 'dailyLegend', 'donutCenterLabel',
  ].forEach((id) => registerEl('div', id));

  [
    'transactionRows', 'invoiceRows', 'forecastRows', 'anomalyRows',
    'userCategoryRows', 'budgetRows', 'recurringRows', 'goalRows',
    'adminCategoryTotalsRows', 'adminModelRows', 'adminUsersRows', 'adminCategoriesRows',
    'adminLabelsRows', 'adminErrorLogsRows', 'adminAuditLogsRows',
  ].forEach((id) => {
    const tbl = registerEl('table');
    const tbody = new FakeElement('tbody', id);
    byId.set(id, tbody);
    tbl.append(tbody);
  });

  ['trendChart', 'donutChart', 'budgetChart', 'dailyChart'].forEach((id) => {
    const wrap = registerEl('div', '', 'chart-wrap');
    const canvas = new FakeElement('canvas', id);
    byId.set(id, canvas);
    wrap.append(canvas);
  });

  ['transactionWallet', 'editTxWallet', 'transferFrom', 'transferTo', 'budgetCategory', 'recurringCategory', 'simulationCategory', 'adminLabelCategory']
    .forEach((id) => registerEl('select', id));
  registerEl('datalist', 'categoryDatalist');

  // Modals
  const confirmModal = registerEl('div', 'confirmModal', 'modal');
  const confirmTitle = new FakeElement('h5', 'confirmModalTitle');
  const confirmBody = new FakeElement('p', 'confirmModalBody');
  const confirmOkBtn = new FakeElement('button', 'confirmModalOkBtn');
  byId.set('confirmModalTitle', confirmTitle);
  byId.set('confirmModalBody', confirmBody);
  byId.set('confirmModalOkBtn', confirmOkBtn);
  confirmModal.append(confirmTitle, confirmBody, confirmOkBtn);

  ['accountModal', 'csvModal', 'jsonModal', 'invoiceModal', 'editResourceModal', 'editTransactionModal']
    .forEach((id) => registerEl('div', id, 'modal'));

  const modalInstances = new Map();
  class FakeBootstrapModal {
    constructor(el) { this.el = el; }
    show() { this.el.classList.add('show'); }
    hide() {
      this.el.classList.remove('show');
      this.el.dispatchEvent({ type: 'hidden.bs.modal' });
    }
    static getOrCreateInstance(el) {
      if (!modalInstances.has(el)) modalInstances.set(el, new FakeBootstrapModal(el));
      return modalInstances.get(el);
    }
    static getInstance(el) { return modalInstances.get(el) || null; }
  }

  const doc = {
    documentElement: root,
    body,
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    createTextNode: (text) => {
      const node = new FakeElement('#text');
      node.textContent = String(text ?? '');
      return node;
    },
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    contains: (el) => Boolean(el),
    addEventListener: (type, fn) => body.addEventListener(type, fn),
    removeEventListener: (type, fn) => body.removeEventListener(type, fn),
  };

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1280,
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    getComputedStyle: () => ({
      display: 'block',
      visibility: 'visible',
      backgroundColor: 'rgb(255, 255, 255)',
      getPropertyValue: () => '',
    }),
    addEventListener() {},
    print() {},
  };
  globalThis.getComputedStyle = globalThis.window.getComputedStyle;
  globalThis.HTMLElement = FakeElement;
  globalThis.requestAnimationFrame = (cb) => { cb(); return 1; };
  globalThis.bootstrap = { Modal: FakeBootstrapModal };
  globalThis.Chart = class FakeChart {
    static defaults = { font: {} };
    constructor() {}
    destroy() {}
    resize() {}
    update() {}
  };

  return { doc, byId, FakeElement };
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return data; },
  };
}

const stateMod = await import('../assets/js/modules/state.js');
const apiMod = await import('../assets/js/modules/api.js');
const uiMod = await import('../assets/js/modules/ui.js');
const userMod = await import('../assets/js/modules/user_workspace.js');
const dashMod = await import('../assets/js/dashboard.js');

test('1. DOM ID static integrity check: every getElementById across assets/js exists in index.html', () => {
  const html = readFileSync(path.resolve('index.html'), 'utf8');
  const htmlIds = new Set();
  const duplicateIds = [];
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    if (htmlIds.has(m[1])) duplicateIds.push(m[1]);
    htmlIds.add(m[1]);
  }
  assert.deepEqual(duplicateIds, [], `Duplicate IDs in index.html: ${duplicateIds.join(', ')}`);

  const jsFiles = [
    'assets/js/dashboard.js',
    'assets/js/modules/state.js',
    'assets/js/modules/api.js',
    'assets/js/modules/ui.js',
    'assets/js/modules/charts.js',
    'assets/js/modules/user_workspace.js',
    'assets/js/modules/admin_console.js',
  ];
  const missingIds = [];
  for (const rel of jsFiles) {
    const src = readFileSync(path.resolve(rel), 'utf8');
    for (const m of src.matchAll(/getElementById\(\s*['"]([A-Za-z0-9_-]+)['"]\s*\)/g)) {
      if (!htmlIds.has(m[1])) {
        missingIds.push(`${rel}: #${m[1]}`);
      }
    }
  }
  assert.deepEqual(missingIds, [], `Missing DOM IDs referenced by JS: ${missingIds.join(', ')}`);
});

test('2. requestJson: CSRF header, friendly network/timeout/500 errors, and 401 session expiration', async () => {
  setupFakeDom();
  stateMod.appState.user = { id: 1, name: 'Test User', email: 'u@demo.vn', role: 'user' };
  stateMod.appState.csrfToken = 'csrf-secret-123';

  const captured = [];
  globalThis.fetch = async (url, opts) => {
    captured.push({ url, method: opts.method || 'GET', csrf: opts.headers.get('X-CSRF-Token') });
    return jsonResponse({ ok: true });
  };

  await apiMod.requestJson('api/transactions.php');
  await apiMod.requestJson('api/transactions.php', { method: 'POST', body: '{}' });
  assert.equal(captured[0].csrf, null, 'GET must not attach CSRF header');
  assert.equal(captured[1].csrf, 'csrf-secret-123', 'POST must attach X-CSRF-Token');

  // Network failure
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(
    () => apiMod.requestJson('api/transactions.php'),
    (err) => err.isNetworkError === true && err.message.includes('Không thể kết nối đến máy chủ')
  );

  // Timeout failure
  globalThis.fetch = async () => {
    const e = new Error('aborted');
    e.name = 'AbortError';
    throw e;
  };
  await assert.rejects(
    () => apiMod.requestJson('api/transactions.php', { timeoutMs: 50 }),
    (err) => err.isTimeout === true && err.message.includes('quá thời gian chờ')
  );

  // HTTP 500 non-JSON
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    async json() { throw new SyntaxError('Unexpected token <'); },
  });
  await assert.rejects(
    () => apiMod.requestJson('api/transactions.php'),
    (err) => err.status === 500 && err.message.includes('Máy chủ gặp sự cố (500)')
  );

  // HTTP 401 triggers authExpiredHandler & resets UI
  let expiredCalled = false;
  apiMod.setAuthExpiredHandler((msg, type) => {
    expiredCalled = true;
    dashMod.resetUiToLogin(msg, type);
  });
  globalThis.fetch = async () => jsonResponse({ error: 'Phiên đăng nhập đã hết hạn.' }, 401);
  await assert.rejects(
    () => apiMod.requestJson('api/transactions.php'),
    (err) => err.isAuthExpired === true && err.status === 401
  );
  assert.equal(expiredCalled, true);
  assert.equal(stateMod.appState.user, null);
  assert.equal(document.getElementById('authPanel').hidden, false);
});

test('3. Anti double-submit: withFormSubmitGuard and withButtonLoading ignore concurrent invocations', async () => {
  const { FakeElement } = setupFakeDom();
  const form = new FakeElement('form');
  const btn = new FakeElement('button');
  btn.innerHTML = 'Lưu';

  let runs = 0;
  let release;
  const gate = new Promise((r) => { release = r; });

  const p1 = uiMod.withFormSubmitGuard(form, btn, 'Đang lưu...', async () => {
    runs += 1;
    assert.equal(btn.disabled, true);
    assert.equal(btn.getAttribute('aria-busy'), 'true');
    assert.equal(form.dataset.submitting, '1');
    await gate;
  });
  const p2 = uiMod.withFormSubmitGuard(form, btn, 'Đang lưu...', async () => {
    runs += 1;
  });

  await p2;
  assert.equal(runs, 1, 'Second concurrent submit must be ignored');
  release();
  await p1;
  assert.equal(btn.disabled, false);
  assert.equal(form.dataset.submitting, undefined);
  assert.equal(btn.innerHTML, 'Lưu');
});

test('4. Logout reliability: server/network failure keeps user logged in and shows clear error toast', async () => {
  setupFakeDom();
  stateMod.appState.user = { id: 2, name: 'Nguyen Van A', email: 'a@demo.vn', role: 'user' };
  stateMod.appState.csrfToken = 'tok';
  document.getElementById('appPanel').hidden = false;
  document.getElementById('authPanel').hidden = true;
  const logoutBtn = document.getElementById('logoutButton');
  logoutBtn.innerHTML = 'Thoát';

  globalThis.fetch = async () => { throw new TypeError('NetworkError'); };
  const failRes = await dashMod.handleLogout(logoutBtn);
  assert.equal(failRes.ok, false);
  assert.notEqual(stateMod.appState.user, null, 'User must NOT be logged out locally when server logout fails');
  assert.equal(document.getElementById('appPanel').hidden, false);
  const toasts = document.getElementById('appToastStack').children;
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].textContent, /Đăng xuất thất bại/);
  assert.equal(logoutBtn.disabled, false);

  // Now server succeeds -> logs out cleanly
  globalThis.fetch = async () => jsonResponse({ ok: true });
  const okRes = await dashMod.handleLogout(logoutBtn);
  assert.equal(okRes.ok, true);
  assert.equal(stateMod.appState.user, null);
  assert.equal(document.getElementById('appPanel').hidden, true);
  assert.equal(document.getElementById('authPanel').hidden, false);
  assert.match(document.getElementById('authAlert').textContent, /đăng xuất an toàn/i);
});

test('5. Targeted refresh & lazy section loading drastically reduce unnecessary API calls', async () => {
  setupFakeDom();
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.includes('dashboard_stats.php')) {
      return jsonResponse({
        kpi: { total_income: 1000, total_expense: 500, net_balance: 500, total_wallet_balance: 2000, savings_rate: 50 },
        trend: [], categories: [], budgets: [], daily: [], insights: [],
      });
    }
    if (url.includes('forecast.php')) {
      return jsonResponse({
        this_month: { already_spent: 500, remaining_expected: 100, estimated_total: 600, status: 'Ổn định' },
        next_month: { total: 600, min_amount: 500, max_amount: 700, confidence: 0.8, items: [] },
        limitations: [],
      });
    }
    if (url.includes('transactions.php')) {
      return jsonResponse({ transactions: [], invoices: [], reconcile_candidates: [] });
    }
    if (url.includes('resource=wallets')) return jsonResponse({ wallets: [] });
    if (url.includes('resource=categories')) return jsonResponse({ categories: [] });
    if (url.includes('resource=budgets')) return jsonResponse({ budgets: [] });
    if (url.includes('resource=recurring')) return jsonResponse({ recurring: [] });
    if (url.includes('resource=goals')) return jsonResponse({ goals: [] });
    if (url.includes('resource=tags')) return jsonResponse({ tags: [] });
    if (url.includes('anomaly.php')) return jsonResponse({ alerts: [] });
    return jsonResponse({});
  };

  // Initial login on userOverview: only 2 calls (dashboard + forecast), NOT 10
  await dashMod.showApp({
    user: { id: 1, name: 'Test User', email: 'u@demo.vn', role: 'user' },
    permissions: [],
    csrf_token: 'tok',
  });
  assert.equal(calls.length, 2, `Expected 2 calls on userOverview login, got ${calls.length}: ${calls.join(', ')}`);

  // Switch to userPlanning: loads 5 planning resources lazily
  calls.length = 0;
  dashMod.switchSection('userPlanning');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 5);

  // Add a goal -> ONLY 1 call (resource=goals)!
  calls.length = 0;
  await userMod.refreshAfterPlanningChange('goals', 'create');
  assert.deepEqual(calls, ['api/resources.php?resource=goals']);

  // Add a tag -> ONLY 1 call (resource=tags)!
  calls.length = 0;
  await userMod.refreshAfterPlanningChange('tags', 'create');
  assert.deepEqual(calls, ['api/resources.php?resource=tags']);

  // Switch to userTransactions -> loads transactions + wallets (categories & tags already fresh!)
  calls.length = 0;
  dashMod.switchSection('userTransactions');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2, `Expected only transactions + wallets, got: ${calls.join(', ')}`);

  // Changing month while on userTransactions -> ONLY 1 call (transactions)!
  calls.length = 0;
  document.getElementById('monthFilter').value = '2026-11';
  await userMod.handleMonthFilterChange();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /api\/transactions\.php\?month=2026-11/);

  // Switching back to userOverview -> refreshes stale dashboard & forecast
  calls.length = 0;
  dashMod.switchSection('userOverview');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2);
});

test('6. Partial network error renders retryable error state on table instead of infinite skeleton', async () => {
  setupFakeDom();
  stateMod.appState.user = { id: 1, name: 'Test User', email: 'u@demo.vn', role: 'user' };
  document.getElementById('appPanel').hidden = false;

  globalThis.fetch = async (url) => {
    if (url.includes('transactions.php')) throw new TypeError('Failed to fetch');
    if (url.includes('resource=wallets')) return jsonResponse({ wallets: [] });
    return jsonResponse({});
  };

  await userMod.refreshUserLoaders(['transactions', 'wallets']);
  const txBody = document.getElementById('transactionRows');
  assert.equal(txBody.rows.length, 1);
  assert.equal(txBody.rows[0].classList.contains('table-error-row'), true);
  assert.match(txBody.textContent, /Không thể tải dữ liệu/);
  assert.match(txBody.textContent, /Thử lại/);
  assert.equal(stateMod.appState.loadedLoaders.has('wallets'), true, 'Healthy sibling loader must still succeed');
});

test('7. Modal confirmAction, auth tab keyboard events, and section switching have zero DOM errors', async () => {
  setupFakeDom();
  dashMod.bindEvents();

  // Confirm modal -> accept
  const pAccept = uiMod.confirmAction('Xóa mục này?', { title: 'Xóa', confirmLabel: 'Đồng ý' });
  assert.equal(document.getElementById('confirmModalTitle').textContent, 'Xóa');
  document.getElementById('confirmModalOkBtn').click();
  assert.equal(await pAccept, true);

  // Confirm modal -> dismiss without clicking OK
  const pCancel = uiMod.confirmAction('Hủy mục này?');
  globalThis.bootstrap.Modal.getInstance(document.getElementById('confirmModal')).hide();
  assert.equal(await pCancel, false);

  // Auth tabs keyboard navigation
  const loginTab = document.getElementById('showLoginTabBtn');
  const regTab = document.getElementById('showRegisterTabBtn');
  loginTab.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(regTab.getAttribute('aria-selected'), 'true');
  assert.equal(document.getElementById('registerForm').hidden, false);
  assert.equal(document.getElementById('loginForm').hidden, true);
  regTab.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(loginTab.getAttribute('aria-selected'), 'true');
  assert.equal(document.getElementById('loginForm').hidden, false);

  // Modal hidden clears editingResource
  stateMod.appState.editingResource = { resource: 'wallets', id: 9 };
  document.getElementById('editResourceModal').dispatchEvent({ type: 'hidden.bs.modal' });
  assert.equal(stateMod.appState.editingResource, null);

  // Switch across all sections without throwing
  for (const key of Object.keys(stateMod.SECTION_META)) {
    dashMod.switchSection(key, { skipFreshCheck: true });
    assert.equal(document.getElementById(`sec-${key}`).hidden, false);
    assert.equal(document.getElementById('topbarTitle').textContent, stateMod.SECTION_META[key].title);
  }
});

test('8. bootApp shows clear warning on network failure instead of silent blank screen', async () => {
  setupFakeDom();
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await dashMod.bootApp();
  assert.equal(document.getElementById('authPanel').hidden, false);
  assert.match(document.getElementById('authAlert').textContent, /Không thể kết nối đến máy chủ/);
});

test('9. Public-auth CSRF: bootApp stores public csrf_token and ensurePublicCsrfToken refreshes after logout', async () => {
  setupFakeDom();
  globalThis.fetch = async (url) => {
    if (url.includes('action=session')) {
      return jsonResponse({ authenticated: false, user: null, csrf_token: 'pub-csrf-001' });
    }
    return jsonResponse({});
  };
  await dashMod.bootApp();
  assert.equal(stateMod.appState.csrfToken, 'pub-csrf-001');

  // After resetUiToLogin clears csrfToken, ensurePublicCsrfToken fetches a fresh token
  dashMod.resetUiToLogin('');
  assert.equal(stateMod.appState.csrfToken, '');
  globalThis.fetch = async () => jsonResponse({ authenticated: false, user: null, csrf_token: 'pub-csrf-002' });
  const refreshed = await dashMod.ensurePublicCsrfToken();
  assert.equal(refreshed, 'pub-csrf-002');
  assert.equal(stateMod.appState.csrfToken, 'pub-csrf-002');
});

test('10. Phase 5 UI: pagination controls, date-range filter/export sync, and due recurring button', async () => {
  setupFakeDom();
  stateMod.appState.csrfToken = 'csrf-p5';
  stateMod.resetPaginationState();

  // Pagination rendering & click callback
  let requestedPage = 0;
  uiMod.renderPagination(
    'transactionsPagination',
    { page: 2, per_page: 25, total: 60, total_pages: 3, has_prev: true, has_next: true },
    (p) => { requestedPage = p; },
    'giao dịch'
  );
  const pgEl = document.getElementById('transactionsPagination');
  assert.equal(pgEl.hidden, false);
  assert.match(pgEl.textContent, /26–50 \/ 60 giao dịch \(trang 2\/3\)/);
  const nextBtn = pgEl.querySelectorAll('button').find((b) => b.textContent === 'Sau');
  assert.ok(nextBtn && !nextBtn.disabled);
  nextBtn.click();
  assert.equal(requestedPage, 3);

  // Date-range filter updates export links and sends date_from/date_to + page/per_page
  document.getElementById('dateFromFilter').value = '2026-02-01';
  document.getElementById('dateToFilter').value = '2026-02-28';
  userMod.updateExportLinks();
  assert.match(document.getElementById('exportCsvLink').href, /date_from=2026-02-01&date_to=2026-02-28/);

  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes('transactions.php')) {
      return jsonResponse({
        transactions: [],
        pagination: { page: 1, per_page: 25, total: 0, total_pages: 1 },
        invoices: [],
        invoice_pagination: { page: 1, per_page: 20, total: 0, total_pages: 1 },
        reconcile_candidates: [],
      });
    }
    if (String(url).includes('resource=recurring')) {
      return jsonResponse({
        due_count: 2,
        recurring: [
          { rule_id: 1, name: 'Internet', amount: 250000, frequency: 'monthly', next_run_date: '2026-12-01', is_active: 1, is_due: 1 },
        ],
      });
    }
    return jsonResponse({});
  };

  await userMod.loadTransactions();
  assert.match(urls[0], /date_from=2026-02-01/);
  assert.match(urls[0], /date_to=2026-02-28/);
  assert.match(urls[0], /page=1/);
  assert.match(urls[0], /per_page=25/);

  await userMod.loadRecurring();
  const dueBtn = document.getElementById('runDueRecurringBtn');
  assert.equal(dueBtn.disabled, false);
  assert.match(dueBtn.textContent, /Ghi nhận đến hạn \(2\)/);
});
