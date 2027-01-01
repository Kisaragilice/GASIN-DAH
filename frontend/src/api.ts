import { API_BASE, ORCHESTRATOR_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from './config.js';
import { clearSession, getToken, getUser, setSession, setUser } from './state/session.js';
import type {
  AdminIdlePolicy,
  AdminLogsResponse,
  AdminOverview,
  AdminUser,
  AgentMeta,
  AiUsageResponse,
  Analysis,
  AnalysisSummary,
  AnalyzeResponse,
  Approval,
  DashboardData,
  EngineeringInputDraft,
  EngineeringModel,
  EngineeringPipelineResult,
  EngineeringRecordSummary,
  FloorPlan,
  FloorsResponse,
  HealthResponse,
  LlmMeta,
  LoginResult,
  NotificationList,
  OrchestratorMeta,
  OrchestratorRequest,
  OrchestratorResult,
  OrchestratorRunSummary,
  Paginated,
  Project,
  ProjectDetail,
  ProjectFile,
  SpecialistCallResult,
  Timeline,
  ToolMeta,
  User,
  WizardForm,
} from './types.js';

// Kompatibilitas: modul lama mengimpor helper sesi dari `api.ts`.
export {
  clearSession, getToken, getUser, isAuthenticated, setSession, setUser,
} from './state/session.js';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  timeout?: number;
  formData?: FormData;
}

interface Envelope<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: { code?: string; message?: string; details?: unknown };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET', body, auth = true, timeout = REQUEST_TIMEOUT_MS, formData = null,
  } = options;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);

  let response: Response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      headers,
      body: formData ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'AbortError';
    throw new ApiError(
      0,
      timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
      timedOut
        ? 'Server API terlalu lama merespons.'
        : `Tidak dapat menghubungi API di ${API_BASE}. Pastikan backend berjalan.`,
    );
  } finally {
    window.clearTimeout(timer);
  }

  let json: Envelope<T> | null = null;
  try { json = await response.json() as Envelope<T>; } catch { json = null; }

  if (!response.ok || (json && json.success === false)) {
    if (response.status === 401 && auth && token) clearSession();
    const err = json?.error ?? {};
    throw new ApiError(
      response.status,
      err.code ?? `HTTP_${response.status}`,
      err.message ?? `Permintaan gagal (HTTP ${response.status}).`,
      err.details,
    );
  }

  return (json ? json.data : null) as T;
}

function queryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

export const api = {
  base: API_BASE,
  request,
  getToken,
  getUser,
  setSession,
  setUser,
  clearSession,

  login: (email: string, password: string) =>
    request<LoginResult>('/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  register: (payload: Record<string, unknown>) =>
    request<LoginResult>('/auth/register', { method: 'POST', body: payload, auth: false }),
  me: () => request<User>('/auth/me'),
  logout: () => request<null>('/auth/logout', { method: 'POST' }),
  heartbeat: () => request<{ online: boolean; last_seen_at: string | null; online_since?: string | null; server_time: string }>(
    '/auth/heartbeat',
    { method: 'POST' },
  ),
  updateProfile: (payload: Partial<User>) => request<User>('/auth/profile', { method: 'PUT', body: payload }),
  changePassword: (payload: { current_password: string; new_password: string; confirm_password: string }) =>
    request<null>('/auth/password', { method: 'POST', body: payload }),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('avatar', file);
    return request<User>('/auth/avatar', { method: 'POST', formData: form });
  },
  deleteAvatar: () => request<User>('/auth/avatar', { method: 'DELETE' }),

  dashboard: () => request<DashboardData>('/dashboard'),

  // Form dinamis dari prompt pengguna (Tahap 1). Skema dihasilkan backend,
  // bukan ditebak UI, agar prompt dan form tidak pernah menyimpang.
  planningForm: (prompt: string, buildingType?: string) =>
    request<WizardForm>('/planning/form', {
      method: 'POST',
      body: { prompt, building_type: buildingType },
    }),

  listProjects: (params: { limit?: number; offset?: number; status?: string; q?: string } = {}) =>
    request<Paginated<Project>>(`/projects${queryString(params)}`),
  getProject: (id: number) => request<ProjectDetail>(`/projects/${id}`),
  createProject: (payload: Record<string, unknown>) =>
    request<Project>('/projects', { method: 'POST', body: payload }),
  updateProject: (id: number, payload: Record<string, unknown>) =>
    request<Project>(`/projects/${id}`, { method: 'PUT', body: payload }),
  updateStatus: (id: number, payload: { status: string; progress?: number }) =>
    request<Project>(`/projects/${id}/status`, { method: 'PATCH', body: payload }),
  deleteProject: (id: number) => request<{ id: number }>(`/projects/${id}`, { method: 'DELETE' }),

  // Tahap 4 — denah per lantai (generate otomatis dari data proyek).
  getFloors: (projectId: number) => request<FloorsResponse>(`/projects/${projectId}/floors`),
  saveFloor: (projectId: number, floorIndex: number, payload: { width_m: number; depth_m: number; ceiling_height_m?: number; rooms: Array<Record<string, unknown>> }) =>
    request<FloorPlan>(`/projects/${projectId}/floors/${floorIndex}`, { method: 'PUT', body: payload }),
  regenerateFloors: (projectId: number, force = false) =>
    request<FloorPlan[]>(`/projects/${projectId}/floors/regenerate`, { method: 'POST', body: { force } }),

  analyze: (projectId: number, body: { mode?: 'auto' | 'deterministic'; wait?: boolean } = {}) =>
    request<AnalyzeResponse>(`/projects/${projectId}/analyze`, { method: 'POST', body }),
  getAnalysis: (projectId: number) => request<Analysis>(`/projects/${projectId}/analysis`),
  listAnalyses: (params: { limit?: number; offset?: number; status?: string } = {}) =>
    request<Paginated<AnalysisSummary>>(`/analyses${queryString(params)}`),
  analysisDetail: (analysisId: number) => request<Analysis>(`/analyses/${analysisId}`),
  getBudget: (projectId: number) => request<{ total_estimate: number; budget_limit: number; remaining: number | null; utilization_pct: number | null; over_budget: boolean; rab_status?: string; rab: Analysis['rab_estimate']; optimization: Analysis['optimization'] }>(`/projects/${projectId}/budget`),
  estimateBudget: (projectId: number) => request<{ total_estimate: number; budget_limit: number; remaining: number | null; utilization_pct: number | null; over_budget: boolean; rab: Analysis['rab_estimate'] }>(`/projects/${projectId}/budget/estimate`, { method: 'POST' }),
  optimizeBudget: (projectId: number) => request<Analysis['optimization']>(`/projects/${projectId}/budget/optimization`, { method: 'POST' }),
  // Fase 6 — AI Orchestrator. Angka tetap dari construction tools di backend.
  // Narasi LLM berjalan sinkron (4 specialist × ±25 s di GPU 8 GB), jadi
  // request ini tidak boleh memakai timeout default 60 s.
  runOrchestrator: (projectId: number, body: OrchestratorRequest) =>
    request<OrchestratorResult>(`/orchestrator/${projectId}`, {
      method: 'POST',
      body,
      timeout: ORCHESTRATOR_TIMEOUT_MS,
    }),
  orchestratorHistory: (projectId: number, limit = 10) =>
    request<OrchestratorRunSummary[]>(`/orchestrator/${projectId}/history${queryString({ limit })}`),
  orchestratorMeta: () => request<OrchestratorMeta>('/orchestrator', { auth: false }),
  // Engineering Engine: output solver/desain deterministik, bukan klaim aman/SNI.
  engineeringModel: (projectId: number) => request<EngineeringModel>(`/engineering/projects/${projectId}/model`),
  runEngineeringPipeline: (projectId: number, body: Record<string, unknown>) =>
    request<EngineeringPipelineResult>(`/engineering/projects/${projectId}/pipeline`, {
      method: 'POST',
      body,
      timeout: 360000,
    }),
  engineeringInput: (projectId: number) => request<EngineeringInputDraft>(`/engineering/projects/${projectId}/engineering-input`),
  saveEngineeringInput: (projectId: number, body: Record<string, unknown>) =>
    request<EngineeringInputDraft>(`/engineering/projects/${projectId}/engineering-input`, {
      method: 'PUT',
      body,
    }),
  engineeringRecord: (projectId: number) => request<EngineeringRecordSummary>(`/engineering/projects/${projectId}/engineering-record`),
  // Specialist dapat dipanggil langsung tanpa orchestrator (Fase 4).
  runSpecialist: (name: string, body: { input?: Record<string, unknown>; narrate?: boolean }) =>
    request<SpecialistCallResult>(`/specialists/${encodeURIComponent(name)}`, {
      method: 'POST',
      body,
      timeout: ORCHESTRATOR_TIMEOUT_MS,
    }),

  // Tahap 3 — kuota AI pengguna & monitoring admin.
  aiUsage: () => request<AiUsageResponse>('/ai/usage'),
  adminOverview: () => request<AdminOverview>('/admin/overview'),
  adminUsers: () => request<AdminUser[]>('/admin/users'),
  adminSetIdlePolicy: (keepLoaded: boolean) => request<AdminIdlePolicy>('/admin/inference/idle-policy', {
    method: 'PUT',
    body: { keep_loaded: keepLoaded },
  }),
  adminDeleteUser: (id: number) => request<{ id: number; email: string; deleted_projects: number; deleted_files: number }>(
    `/admin/users/${id}`,
    { method: 'DELETE' },
  ),
  adminLogs: (params: { level?: string; category?: string; limit?: number; offset?: number } = {}) =>
    request<AdminLogsResponse>(`/admin/logs${queryString(params)}`),

  getTimeline: (projectId: number) => request<{ analysis_id: number | null; timeline: Timeline }>(`/projects/${projectId}/timeline`),
  updateTimeline: (projectId: number, progress: number) =>
    request<{ project_id: number; progress: number; timeline: Timeline }>(`/projects/${projectId}/timeline/update`, { method: 'POST', body: { progress } }),

  getApprovals: (analysisId: number) => request<Approval[]>(`/analyses/${analysisId}/approvals`),
  decide: (analysisId: number, approvalId: number, payload: { selected_option: string; rejection_reason?: string }) =>
    request<{
      approval: Approval;
      pending_approvals: number;
      analysis_status: string;
      rab_status?: string;
      rab_validation?: Record<string, unknown> | null;
      project_status?: string | null;
      audit_event?: Record<string, unknown>;
    }>(`/analyses/${analysisId}/approvals/${approvalId}/decision`, { method: 'POST', body: payload }),
  getApprovalAudit: (analysisId: number) =>
    request<Analysis['audit_trail']>(`/analyses/${analysisId}/audit`),

  notifications: (params: { unread?: boolean; limit?: number; offset?: number } = {}) =>
    request<NotificationList>(`/notifications${queryString({ unread: params.unread ? 1 : undefined, limit: params.limit, offset: params.offset })}`),
  markAllRead: () => request<{ updated: number }>('/notifications/read-all', { method: 'POST' }),
  markRead: (id: number) => request<{ updated: number }>(`/notifications/${id}/read`, { method: 'PATCH' }),

  metaAgents: () => request<AgentMeta[]>('/meta/agents', { auth: false }),
  metaTools: () => request<ToolMeta[]>('/meta/tools', { auth: false }),
  metaLlm: () => request<LlmMeta>('/meta/llm', { auth: false }),
  health: () => request<HealthResponse>('/health', { auth: false, timeout: 8000 }),

  listFiles: (projectId: number) => request<ProjectFile[]>(`/projects/${projectId}/files`),
  uploadFile: (projectId: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<ProjectFile>(`/projects/${projectId}/files`, { method: 'POST', formData: form });
  },
  deleteFile: (projectId: number, fileId: number) =>
    request<{ id: number }>(`/projects/${projectId}/files/${fileId}`, { method: 'DELETE' }),
  reprocessFile: (projectId: number, fileId: number) =>
    request<ProjectFile>(`/projects/${projectId}/files/${fileId}/reprocess`, { method: 'POST' }),
  /** Export RAB aktual ke Excel (.xlsx). */
  downloadRabExport: async (projectId: number, analysisId?: number): Promise<Blob> => {
    const token = getToken();
    const query = analysisId ? `?analysis_id=${analysisId}` : '';
    const response = await fetch(`${API_BASE}/projects/${projectId}/rab/export${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      let message = 'RAB belum dapat diekspor.';
      try {
        const body = await response.json() as { error?: { message?: string } };
        if (body?.error?.message) message = body.error.message;
      } catch { /* respons bukan JSON */ }
      throw new ApiError(response.status, 'EXPORT_FAILED', message);
    }
    return response.blob();
  },
  /** Gambar kerja teknis langsung PDF — terpisah dari export RAB. */
  downloadDrawings: async (projectId: number): Promise<Blob> => {
    const token = getToken();
    const response = await fetch(`${API_BASE}/projects/${projectId}/drawings/export`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      let message = 'Gambar kerja belum dapat diekspor.';
      try {
        const body = await response.json() as { error?: { message?: string } };
        if (body?.error?.message) message = body.error.message;
      } catch { /* respons bukan JSON */ }
      throw new ApiError(response.status, 'EXPORT_FAILED', message);
    }
    return response.blob();
  },
  downloadFile: async (projectId: number, fileId: number): Promise<Blob> => {
    const token = getToken();
    const response = await fetch(`${API_BASE}/projects/${projectId}/files/${fileId}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new ApiError(response.status, 'DOWNLOAD_FAILED', 'File tidak dapat diunduh.');
    return response.blob();
  },
};
