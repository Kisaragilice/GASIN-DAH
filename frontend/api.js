/* =========================================================
   Rumah Tumbuh AI — api.js
   Klien API + manajemen sesi JWT.
   ========================================================= */
(function (global) {
  'use strict';

  const config = global.RT_CONFIG || {};
  const BASE = (config.API_BASE || '/api').replace(/\/$/, '');
  const TOKEN_KEY = 'rt_token';
  const USER_KEY = 'rt_user';
  const TIMEOUT = Number(config.REQUEST_TIMEOUT_MS) || 60000;

  class ApiError extends Error {
    constructor(status, code, message, details) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }

  function getToken() {
    try { return global.localStorage.getItem(TOKEN_KEY); } catch { return null; }
  }

  function getUser() {
    try {
      const raw = global.localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function setSession(payload) {
    if (!payload || !payload.token) return;
    try {
      global.localStorage.setItem(TOKEN_KEY, payload.token);
      if (payload.user) global.localStorage.setItem(USER_KEY, JSON.stringify(payload.user));
    } catch { /* storage bisa diblokir */ }
  }

  function setUser(user) {
    try { global.localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch { /* ignore */ }
  }

  function clearSession() {
    try {
      global.localStorage.removeItem(TOKEN_KEY);
      global.localStorage.removeItem(USER_KEY);
    } catch { /* ignore */ }
  }

  async function request(path, options = {}) {
    const {
      method = 'GET',
      body,
      auth = true,
      timeout = TIMEOUT,
      formData = null,
    } = options;

    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const token = getToken();
    if (auth && token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    let response;
    try {
      response = await fetch(BASE + path, {
        method,
        headers,
        body: formData || (body === undefined ? undefined : JSON.stringify(body)),
        signal: controller.signal,
      });
    } catch (error) {
      const timedOut = error.name === 'AbortError';
      throw new ApiError(
        0,
        timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
        timedOut
          ? 'Server API terlalu lama merespons.'
          : `Tidak dapat menghubungi API di ${BASE}. Pastikan backend berjalan.`
      );
    } finally {
      clearTimeout(timer);
    }

    let json = null;
    try { json = await response.json(); } catch { json = null; }

    if (!response.ok || (json && json.success === false)) {
      if (response.status === 401 && auth && token) clearSession();
      const err = (json && json.error) || {};
      throw new ApiError(
        response.status,
        err.code || `HTTP_${response.status}`,
        err.message || `Permintaan gagal (HTTP ${response.status}).`,
        err.details
      );
    }

    return json ? json.data : null;
  }

  const api = {
    BASE,
    request,
    getToken,
    getUser,
    setSession,
    setUser,
    clearSession,

    login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password }, auth: false }),
    register: (payload) => request('/auth/register', { method: 'POST', body: payload, auth: false }),
    me: () => request('/auth/me'),
    verifyStatus: () => request('/auth/verify-status', { method: 'POST' }),

    dashboard: () => request('/dashboard'),
    listProjects: (params = {}) => {
      const query = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') query.set(key, value);
      });
      const suffix = query.toString() ? `?${query.toString()}` : '';
      return request(`/projects${suffix}`);
    },
    getProject: (id) => request(`/projects/${id}`),
    createProject: (payload) => request('/projects', { method: 'POST', body: payload }),
    updateProject: (id, payload) => request(`/projects/${id}`, { method: 'PUT', body: payload }),
    updateStatus: (id, payload) => request(`/projects/${id}/status`, { method: 'PATCH', body: payload }),

    analyze: (projectId, body = {}) => request(`/projects/${projectId}/analyze`, { method: 'POST', body }),
    getAnalysis: (projectId) => request(`/projects/${projectId}/analysis`),
    analysisDetail: (analysisId) => request(`/analyses/${analysisId}`),
    getAgents: (projectId) => request(`/projects/${projectId}/agents`),
    getBudget: (projectId) => request(`/projects/${projectId}/budget`),
    estimateBudget: (projectId) => request(`/projects/${projectId}/budget/estimate`, { method: 'POST' }),
    optimizeBudget: (projectId) => request(`/projects/${projectId}/budget/optimization`, { method: 'POST' }),
    getTimeline: (projectId) => request(`/projects/${projectId}/timeline`),
    updateTimeline: (projectId, payload) => request(`/projects/${projectId}/timeline/update`, { method: 'POST', body: payload }),

    getApprovals: (analysisId) => request(`/analyses/${analysisId}/approvals`),
    decide: (analysisId, approvalId, payload) => request(
      `/analyses/${analysisId}/approvals/${approvalId}/decision`,
      { method: 'POST', body: payload }
    ),

    notifications: (unreadOnly = false) => request(`/notifications${unreadOnly ? '?unread=1' : ''}`),
    markAllRead: () => request('/notifications/read-all', { method: 'POST' }),
    markRead: (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }),

    metaAgents: () => request('/meta/agents', { auth: false }),
    metaTools: () => request('/meta/tools', { auth: false }),
    metaLlm: () => request('/meta/llm', { auth: false }),
    health: () => request('/health', { auth: false, timeout: 8000 }),

    listFiles: (projectId) => request(`/projects/${projectId}/files`),
    uploadFile: (projectId, file) => {
      const form = new FormData();
      form.append('file', file);
      return request(`/projects/${projectId}/files`, { method: 'POST', formData: form });
    },
  };

  global.RTAPI = api;
  global.RTApiError = ApiError;
})(window);
