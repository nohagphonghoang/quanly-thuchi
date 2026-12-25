import { appState } from './state.js';

const DEFAULT_TIMEOUT_MS = 30000;
const loaderSeq = new Map();
const inFlightTasks = new Set();

let authExpiredHandler = null;

export function setAuthExpiredHandler(handler) {
  authExpiredHandler = typeof handler === 'function' ? handler : null;
}

export function beginLoaderRequest(loaderKey) {
  const next = (loaderSeq.get(loaderKey) || 0) + 1;
  loaderSeq.set(loaderKey, next);
  return next;
}

export function isLatestLoaderRequest(loaderKey, seq) {
  return loaderSeq.get(loaderKey) === seq;
}

export function resetLoaderSequences() {
  loaderSeq.clear();
}

export function isTaskInFlight(key) {
  return inFlightTasks.has(key);
}

export async function runGuardedTask(key, taskFn) {
  if (key && inFlightTasks.has(key)) {
    return undefined;
  }
  if (key) inFlightTasks.add(key);
  try {
    return await taskFn();
  } finally {
    if (key) inFlightTasks.delete(key);
  }
}

export function resetInFlightTasks() {
  inFlightTasks.clear();
}

export async function requestJson(url, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...fetchOptions } = options;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  const headers = new Headers(fetchOptions.headers || {});
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && appState.csrfToken) {
    headers.set('X-CSRF-Token', appState.csrfToken);
  }

  let controller = null;
  let timer = null;
  if (!fetchOptions.signal && typeof AbortController !== 'undefined' && timeoutMs > 0) {
    controller = new AbortController();
    fetchOptions.signal = controller.signal;
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  let response;
  try {
    response = await fetch(url, { ...fetchOptions, headers });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (err && err.name === 'AbortError') {
      const timeoutError = new Error('Yêu cầu quá thời gian chờ phản hồi từ máy chủ. Vui lòng thử lại.');
      timeoutError.isTimeout = true;
      timeoutError.isNetworkError = true;
      throw timeoutError;
    }
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const netError = new Error(
      isOffline
        ? 'Không có kết nối mạng. Vui lòng kiểm tra kết nối và thử lại.'
        : 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng hoặc thử lại sau.'
    );
    netError.isNetworkError = true;
    throw netError;
  } finally {
    if (timer) clearTimeout(timer);
  }

  let payload = null;
  let parseFailed = false;
  try {
    payload = await response.json();
  } catch {
    parseFailed = true;
  }

  if (!response.ok) {
    if (response.status === 401 && appState.user) {
      if (authExpiredHandler) {
        authExpiredHandler('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'warning');
      }
      const authError = new Error((payload && payload.error) || 'Phiên đăng nhập đã hết hạn.');
      authError.isAuthExpired = true;
      authError.status = 401;
      throw authError;
    }
    const fallbackMessage = response.status >= 500
      ? `Máy chủ gặp sự cố (${response.status}). Vui lòng thử lại sau.`
      : `Yêu cầu thất bại (${response.status}).`;
    const httpError = new Error((payload && payload.error) || fallbackMessage);
    httpError.status = response.status;
    throw httpError;
  }

  if (parseFailed || payload === null) {
    const parseError = new Error('Máy chủ trả về dữ liệu không hợp lệ.');
    parseError.status = response.status;
    throw parseError;
  }

  return payload;
}
