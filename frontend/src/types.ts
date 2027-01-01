/** Tipe data bersama untuk seluruh frontend. */

export type Role = 'user' | 'demo' | 'admin';

export interface User {
  id: number;
  name: string;
  email: string;
  student_id?: string | null;
  institution?: string | null;
  level?: string | null;
  is_verified: boolean;
  role: Role;
  avatar?: string | null;
  avatar_url?: string | null;
  created_at?: string;
}

export type ProjectStatus =
  | 'draft'
  | 'in_analysis'
  | 'waiting_approval'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'archived';

export interface LandInfo {
  length?: number;
  width?: number;
  area?: number;
  location?: string;
  [key: string]: unknown;
}

export type QualityLevel = 'hemat' | 'standar' | 'premium';

export interface RoomRequirement {
  key: string;
  label?: string;
  count: number;
  area?: number;
  /** Penugasan ruang ke lantai tertentu (1-8); kosong = lantai 1/semua. */
  floor?: number;
}

export interface BuildingRequirements {
  /** Jenis bangunan bebas: tidak dibatasi kategori tetap. */
  building_type?: string;
  floors?: number;
  bedrooms?: number;
  bathrooms?: number;
  occupants?: number;
  style?: string;
  quality?: QualityLevel;
  /** Kombinasi kualitas per kelompok pekerjaan (struktur, dinding, atap, mep). */
  quality_mix?: Record<string, QualityLevel>;
  rooms?: RoomRequirement[];
  priorities?: string[];
  /** Timeline konstruksi opsional. */
  timeline_enabled?: boolean;
  extra_room?: string;
  priority?: string;
  notes?: string;
  ceiling_height_m?: number;
  ventilation_ratio?: number;
  [key: string]: unknown;
}

/* ------------------- Form dinamis dari prompt (Tahap 1) ------------------- */

export type WizardFieldType = 'text' | 'number' | 'textarea' | 'rooms' | 'quality_mix' | 'multi' | 'toggle';

export interface WizardField {
  key: string;
  type: WizardFieldType;
  label: string;
  hint?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  free_text?: boolean;
  suggestions?: string[];
  options?: Array<{ key: string; label: string } | string>;
  groups?: Array<{ key: string; label: string }>;
}

export interface WizardForm {
  building_type: string;
  detected: string[];
  detected_sources: string[];
  fields: WizardField[];
  values: {
    name: string;
    location: string;
    building_type: string;
    length: number;
    width: number;
    land_area: number;
    floors: number;
    occupants: number;
    rooms: RoomRequirement[];
    quality_mix: Record<string, QualityLevel>;
    style: string;
    priorities: string[];
    timeline_enabled: boolean;
    notes: string;
  };
  notes: string[];
  prompt?: string;
  generated_at?: string;
}

export interface Project {
  id: number;
  user_id: number;
  name: string;
  location: string | null;
  status: ProjectStatus;
  progress: number;
  budget_limit: number | null;
  land_info: LandInfo;
  building_requirements: BuildingRequirements;
  latest_analysis_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail extends Project {
  steps: Array<{ id: number; project_id: number; step_number: number; data: Record<string, unknown>; created_at: string }>;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export type AnalysisStatus = 'queued' | 'running' | 'waiting_approval' | 'approved' | 'changes_requested' | 'completed' | 'failed';

export interface AgentExecution {
  id: number;
  analysis_id: number;
  project_id: number;
  agent_name: string;
  agent_label: string;
  status: string;
  progress: number;
  mode: 'llm' | 'deterministic' | 'pending' | null;
  reasoning: string | null;
  output: Record<string, unknown> | null;
  tokens_input: number;
  tokens_output: number;
  cost: number;
  error: string | null;
  started_at: string;
  executed_at: string | null;
}

export interface ToolCall {
  id: number;
  analysis_id: number;
  execution_id: number | null;
  agent_name: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  result: unknown;
  status: 'running' | 'ok' | 'error';
  duration_ms: number;
  created_at: string;
}

export interface ApprovalOption {
  value: string;
  label: string;
  description?: string;
  /** Dampak nyata opsi terhadap status RAB/proyek (Tahap 2). */
  impact?: string;
  effect?: {
    rab_status?: string;
    project_status?: string;
    [key: string]: unknown;
  };
}

export interface ApprovalEvent {
  id: number;
  analysis_id: number | null;
  project_id: number | null;
  approval_id: number | null;
  user_id: number | null;
  user_name?: string | null;
  actor_type: string;
  action: string;
  decision_type: string | null;
  from_status: string | null;
  to_status: string | null;
  selected_option: string | null;
  reason: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface Approval {
  id: number;
  analysis_id: number;
  execution_id: number | null;
  decision_type: string;
  title: string;
  description: string | null;
  options: ApprovalOption[];
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  selected_option: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface RabItem {
  item: string;
  category: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total: number;
  source?: string;
}

export interface RabMissingComponent {
  group: string;
  identity?: string | null;
  uraian: string;
  unit?: string | null;
  koefisien?: number | null;
  reason?: string;
}

export interface RabIssueDetail {
  code: string;
  label: string;
  description: string;
  solution: string;
  severity?: string;
  count?: number;
}

export interface RabLine {
  wbs_code: string | null;
  work_code: string | null;
  name: string | null;
  volume: number | null;
  unit: string | null;
  volume_basis?: string | null;
  volume_formula?: string | null;
  unit_price: number | null;
  total: number | null;
  status: 'complete' | 'partial' | 'unavailable' | string;
  issues: string[];
  issue_details?: RabIssueDetail[];
  partial_reason?: string | null;
  missing_price_count?: number;
  missing_components?: RabMissingComponent[];
  price_status?: string | null;
  price_year?: number | null;
  source_variance?: Record<string, unknown> | null;
}

export interface RabValidation {
  status: string;
  accepted: boolean;
  decided_by: number | null;
  decided_at: string;
  note?: string | null;
  decisions?: Array<Record<string, unknown>>;
}

export interface ProjectDocumentSummary {
  file_id: number | null;
  file_name: string;
  file_type?: string | null;
  extraction_status: string;
  extracted_chars?: number;
  excerpt?: string | null;
}

export interface RabSource {
  kind?: string;
  id?: string | number | null;
  label?: string;
  detail?: Record<string, unknown>;
}

export interface RabBreakdown {
  struktur?: number;
  finishing?: number;
  atap?: number;
  mep?: number;
  kontingensi?: number;
  [key: string]: number | undefined;
}

export interface RabTakeoff {
  building_area: number;
  floors: number;
  scale_vs_reference: number;
  lines_derived: number;
  lines_skipped: number;
  skipped: { wbs_code: string; reason: string }[];
}

export interface RabEstimate {
  building_area: number | null;
  total_estimate: number;
  subtotal_calculated?: number | null;
  grand_total?: number | null;
  tax_rate?: number | null;
  breakdown: RabBreakdown;
  breakdown_by_source_section?: Record<string, number>;
  by_section?: Array<{
    section?: string | { name?: string; code?: string };
    name?: string;
    code?: string;
    count?: number;
    subtotal?: number;
    unavailable?: number;
  }>;
  items: RabItem[];
  /** Semua baris RAB (termasuk partial/unavailable) untuk tabel detail & export. */
  lines?: RabLine[];
  counts?: { complete: number; partial: number; unavailable: number } | null;
  assumptions?: string[];
  warnings?: string[];
  sources?: RabSource[];
  documents?: ProjectDocumentSummary[];
  documents_summary?: { total: number; extracted: number; metadata_only: number; failed: number } | null;
  validation?: RabValidation | null;
  price_status?: string | null;
  price_year?: number | null;
  quality_mix?: Record<string, string> | null;
  quality_pricing?: string | null;
  unresolved?: Array<Record<string, unknown>>;
  /** `project_takeoff` = volume dari data proyek; `reference_catalog` = RAB acuan. */
  volume_source?: 'project_takeoff' | 'reference_catalog' | null;
  takeoff?: RabTakeoff | null;
  /** Rekap harga satuan dasar dari komponen AHSP baris RAB (bahan/upah/alat). */
  basic_prices?: RabBasicPrices | null;
  /** Ringkasan arti kode temuan baris RAB + solusinya. */
  issue_summary?: RabIssueDetail[];
  confidence?: number;
}

/** Satu harga satuan dasar yang dipakai baris RAB. */
export interface RabBasicPrice {
  identity: string;
  uraian: string;
  kind: 'bahan' | 'upah' | 'alat' | 'lainnya' | string;
  kelompok_sumber?: string;
  unit: string | null;
  price_code: string | null;
  harga_satuan: number | null;
  /** Harga berbeda yang muncul untuk komponen sama (mis. varian/satuan lain). */
  harga_satuan_alternatif: number[];
  total_koefisien: number;
  total_quantity: number;
  biaya: number | null;
  price_available: boolean;
  used_in_lines: number;
}

export interface RabBasicPrices {
  items: RabBasicPrice[];
  by_kind: Record<string, { count: number; biaya: number; tanpa_harga: number }>;
  total_biaya_komponen: number;
  component_count: number;
  unique_components: number;
  missing_price_count: number;
  components_with_multiple_prices: number;
  price_status: string;
  price_year: number | null;
  note: string;
}

export interface OptimizationSuggestion {
  area: string;
  original: string;
  optimized: string;
  savings: number;
  reason?: string;
}

export interface Optimization {
  potential_savings: number;
  savings_pct: number;
  suggestions: OptimizationSuggestion[];
  supplier_comparison: Array<Record<string, unknown>>;
  roi?: { roi_percent?: number; payback_months?: number };
  confidence?: number;
}

export interface TimelineTask { name: string; done: boolean }
export interface TimelinePhase {
  id: string;
  name: string;
  order: number;
  start_date: string;
  end_date: string;
  duration_weeks: number;
  progress: number;
  status: 'pending' | 'active' | 'completed';
  tasks: TimelineTask[];
}
export interface Timeline {
  /** false bila pengguna tidak meminta jadwal konstruksi (timeline opsional). */
  enabled?: boolean;
  start_date: string;
  end_date: string;
  total_weeks: number;
  progress: number;
  current_phase: string;
  phases: TimelinePhase[];
  phases_from_planning?: string[];
}

export interface Zonation {
  id: string;
  name: string;
  area: string;
  suitability?: number;
  pros?: string[];
  cons?: string[];
  building_area?: number;
  footprint_area?: number;
  recommendation_score?: number;
  [key: string]: unknown;
}

export interface QaIssue {
  code?: string;
  title?: string;
  label?: string;
  severity?: 'critical' | 'warning' | 'info' | string;
  message: string;
  risk?: string | null;
  recommendation?: string | null;
  user_action?: string | null;
  evidence?: unknown;
  [key: string]: unknown;
}

export interface QaReport {
  compliance_status?: string;
  quality_score?: number;
  issues?: QaIssue[];
  checks?: Array<Record<string, unknown>>;
  risks?: Array<Record<string, unknown>>;
  recommendations?: string[];
  report?: Record<string, unknown>;
}

export interface CostTracking {
  mode: string;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_cost: number;
  per_agent: Record<string, { mode: string; prompt_tokens: number; completion_tokens: number; cost: number; tool_calls: number }>;
  total_tool_calls: number;
  llm_disabled_after_error: boolean;
}

export interface Analysis {
  id: number;
  project_id: number;
  status: AnalysisStatus;
  mode: string;
  progress: number;
  confidence_score: number | null;
  summary: string | null;
  zonations: Zonation[];
  rab_estimate: RabEstimate | null;
  timeline: Timeline | null;
  optimization: Optimization | null;
  qa_report: QaReport | null;
  feasibility: Record<string, unknown>;
  cost_tracking: CostTracking | null;
  rab_status?: 'unvalidated' | 'pending_review' | 'approved' | 'changes_requested' | 'rejected' | string;
  rab_validated_at?: string | null;
  documents_used?: ProjectDocumentSummary[];
  audit_trail?: ApprovalEvent[];
  error: string | null;
  created_at: string;
  completed_at: string | null;
  agents: AgentExecution[];
  tool_calls: ToolCall[];
  approvals: Approval[];
}

export interface AnalysisSummary {
  id: number;
  project_id: number;
  project_name: string;
  status: AnalysisStatus;
  mode: string;
  progress: number;
  confidence_score: number | null;
  summary: string | null;
  created_at: string;
  completed_at: string | null;
  pending_approvals: number;
  tool_calls: number;
  /** Posisi nyata di antrean AI (hanya saat status queued). */
  queue_position?: number | null;
  queue_total?: number | null;
  queue_waiting_ms?: number | null;
  /** Waktu mulai nyata & durasi berjalan (hanya saat status running). */
  started_at?: string | null;
  elapsed_ms?: number | null;
}

export interface DashboardData {
  projects: number;
  total_budget: number;
  avg_progress: number;
  analyses: number;
  pending_approvals: number;
  tool_calls: number;
  unread_notifications: number;
  latest_project_id: number | null;
  latest_analysis_id: number | null;
  recent_analyses: Array<{
    id: number;
    project_id: number;
    status: AnalysisStatus;
    confidence_score: number | null;
    summary: string | null;
    completed_at: string | null;
    project_name: string;
  }>;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  title: string;
  message: string | null;
  is_read: number;
  created_at: string;
}

export interface NotificationList {
  items: NotificationItem[];
  unread: number;
  total?: number;
}

export interface ProjectFile {
  id: number;
  project_id: number;
  file_name: string;
  file_path: string;
  file_type: string | null;
  file_size: number | null;
  uploaded_at: string;
  extraction_status?: 'pending' | 'extracted' | 'partial' | 'metadata_only' | 'failed' | 'unsupported' | string;
  extraction_error?: string | null;
  extraction_excerpt?: string | null;
  extracted_chars?: number;
  extracted_at?: string | null;
}

export interface HealthResponse {
  status: string;
  database: string;
  agent_mode: string;
  ai: { available: boolean; model?: string; latency_ms?: number; error?: string; models?: string[] };
  timestamp: string;
}

export interface LlmMeta {
  base_url?: string;
  model: string;
  temperature: number;
  max_tokens: number;
  max_steps: number;
  analysis_budget_ms: number;
  mode: string;
  available: boolean;
  latency_ms?: number;
  error?: string;
  models?: string[];
}

/* ------------------------------------------------------------------ */
/* Tahap 3 — kuota AI, admin monitoring                                */
/* ------------------------------------------------------------------ */

export interface AiQuota {
  user_id: number;
  role: Role;
  limit: number;
  used: number;
  remaining: number | null;
  unlimited: boolean;
  tokens_input: number;
  tokens_output: number;
  window: string;
  reset_at: string;
}

export interface AiUsageRecord {
  id: number;
  kind: string;
  label: string | null;
  status: string;
  queued_at: string;
  started_at: string | null;
  finished_at: string | null;
  wait_ms: number | null;
  duration_ms: number | null;
  tokens_input: number;
  tokens_output: number;
  error: string | null;
}

export interface AiUsageResponse {
  quota: AiQuota;
  queue: {
    active: number;
    pending: number;
    max_pending: number;
    concurrency: number;
    mine?: {
      active: number;
      pending: number;
      position: number | null;
      waiting_ms: number | null;
      items: Array<{ position: number; kind: string; waiting_ms: number }>;
    };
  };
  recent: AiUsageRecord[];
}

export interface AdminLogEntry {
  id: number;
  level: string;
  category: string;
  message: string;
  user_id: number | null;
  user_name?: string | null;
  user_role?: string | null;
  request_id?: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface AdminInferenceRuntime {
  mode: 'gpu' | 'cpu' | 'unknown';
  label: string;
  device?: string | null;
  gpu_layers?: number | null;
  threads?: number | null;
  model?: string | null;
  updated_at?: string | null;
  source?: string;
}

export interface AdminPresenceUser {
  id: number;
  name: string;
  email: string;
  role: string;
  online: boolean;
  last_seen_at: string | null;
  online_since: string | null;
  seconds_since_seen: number | null;
}

export interface AdminPresence {
  threshold_s: number;
  total_users: number;
  online_count: number;
  online_users: AdminPresenceUser[];
  users: AdminPresenceUser[];
}

export interface AdminGpuMetrics {
  available: boolean;
  source?: string;
  note?: string;
  name?: string | null;
  pci_id?: string | null;
  driver?: string | null;
  vram_used_gb?: number | null;
  vram_allocated_gb?: number | null;
  vram_reserved_gb?: number | null;
  vram_total_gb?: number | null;
  vram_free_gb?: number | null;
  vram_percent?: number | null;
  utilization_percent?: number | null;
  mem_utilization_percent?: number | null;
  temperature_c?: number | null;
  power_w?: number | null;
  fan_rpm?: number | null;
  torch?: string | null;
}

export interface AdminSystemProcessMetrics {
  available: boolean;
  note?: string;
  pid?: number;
  rss_mb?: number | null;
  rss_hwm_mb?: number | null;
  cpu_percent?: number | null;
  threads?: number | null;
  uptime_s?: number | null;
}

export interface AdminSystemMemoryMetrics {
  available: boolean;
  source?: string;
  note?: string;
  cpu_count?: number | null;
  cpu_percent?: number | null;
  load_avg?: number[] | null;
  ram_total_gb?: number | null;
  ram_used_gb?: number | null;
  ram_available_gb?: number | null;
  ram_free_gb?: number | null;
  ram_percent?: number | null;
  swap_total_gb?: number | null;
  swap_used_gb?: number | null;
  swap_percent?: number | null;
  uptime_s?: number | null;
  process?: AdminSystemProcessMetrics | null;
}

export interface AdminIdlePolicy {
  available: boolean;
  keep_loaded: boolean;
  auto_unload: boolean;
  idle_unload_seconds: number | null;
  updated_at: string | null;
  sleeping?: boolean;
  idle_since_s?: number;
  idle_remaining_s?: number | null;
  last_activity_at?: string | null;
}

export interface AdminOverview {
  timestamp: string;
  presence?: AdminPresence;
  server: {
    status: string;
    uptime_s: number;
    node: string;
    platform: string;
    env: string;
    cpu_count: number;
    load_avg: Array<number | null>;
    memory: {
      process_rss_mb: number | null;
      heap_used_mb: number | null;
      heap_total_mb: number | null;
      system_total_mb: number | null;
      system_free_mb: number | null;
    };
  };
  database: {
    status: string;
    counts?: Record<string, number>;
    error?: string;
  };
  ai: {
    model: {
      configured: boolean;
      reachable: boolean;
      model?: string;
      model_available?: boolean;
      models?: string[];
      error?: string;
    };
    inference: {
      reachable: boolean;
      available: boolean;
      status?: string;
      model?: string | null;
      loaded_at?: string | null;
      load_seconds?: number | null;
      requests?: number | null;
      errors?: number | null;
      last_error?: string | null;
      max_new_tokens?: number | null;
      max_prompt_tokens?: number | null;
      cuda?: boolean | null;
      device?: string | null;
      is_sleeping?: boolean | null;
      sleeping?: boolean | null;
      model_loaded?: boolean | null;
      model_alias?: string | null;
      idle_policy?: AdminIdlePolicy | null;
      gpu?: AdminGpuMetrics | null;
      system?: AdminSystemMemoryMetrics | null;
      queue?: { active?: number; waiting?: number; concurrency?: number } | null;
      runtime?: AdminInferenceRuntime;
      error?: string;
    };
    runtime?: AdminInferenceRuntime;
    knowledge: { ready: boolean; documents?: number; provider?: string; model?: string; indexed_at?: string | null; error?: string };
    idle_policy?: AdminIdlePolicy;
    gpu: AdminGpuMetrics;
    system_memory: AdminSystemMemoryMetrics;
  };
  queue: {
    concurrency: number;
    active: number;
    pending: number;
    max_pending: number;
    active_requests: Array<{
      id: number;
      user_id: number;
      user_name?: string | null;
      user_email?: string | null;
      role: string;
      kind: string;
      label: string | null;
      project_id: number | null;
      started_at: string;
      elapsed_ms: number;
    }>;
    pending_summary: Array<{
      id: number | null;
      position: number;
      user_id: number;
      user_name?: string | null;
      user_email?: string | null;
      role: string;
      kind: string;
      label: string | null;
      project_id: number | null;
      waiting_ms: number;
    }>;
    by_user: Array<{
      user_id: number;
      user_name: string | null;
      user_email: string | null;
      role: string;
      active: number;
      pending: number;
      total: number;
      earliest_wait_ms: number | null;
      current: { kind: string; label: string | null; request_id: number | null; position?: number } | null;
    }>;
    totals: { completed: number; failed: number; rejected: number; timed_out: number; cancelled: number };
    timeout_ms: number;
  };
  recent_requests: Array<{
    id: number;
    user_id: number | null;
    user_name?: string | null;
    user_role?: string | null;
    kind: string;
    label: string | null;
    status: string;
    project_id: number | null;
    queued_at: string;
    started_at: string | null;
    finished_at: string | null;
    wait_ms: number | null;
    duration_ms: number | null;
    tokens_input: number;
    tokens_output: number;
    error: string | null;
  }>;
  usage_per_user: Array<{
    user_id: number;
    name: string;
    email: string;
    role: string;
    used_today: number;
    completed_today: number;
    failed_today: number;
    tokens_input: number;
    tokens_output: number;
    last_request_at: string | null;
    quota_limit: number;
    quota_unlimited: boolean;
    quota_remaining: number | null;
    queue_active: number;
    queue_pending: number;
    queue_position: number | null;
    queue_kind: string | null;
    queue_label: string | null;
    online?: boolean;
    last_seen_at?: string | null;
  }>;
  recent_errors: AdminLogEntry[];
  recent_activity: AdminLogEntry[];
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: string;
  level: string | null;
  institution: string | null;
  student_id: string | null;
  is_verified: boolean;
  created_at: string;
  ai_requests_total: number;
  ai_requests_today: number;
  last_ai_at: string | null;
  quota_limit: number;
  quota_remaining: number | null;
  queue_active: number;
  queue_pending: number;
  online?: boolean;
  last_seen_at?: string | null;
}

export interface AdminLogsResponse {
  items: AdminLogEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface SpecialistCallResult {
  agent: string;
  status: string;
  summary: string;
  result: Record<string, unknown>;
  assumptions: string[];
  missing_information: string[];
  warnings: string[];
  sources: Array<{ kind: string; id?: string | null; label?: string | null }>;
  next_actions: string[];
  calculations: Array<Record<string, unknown>>;
  narration: string | null;
  llm: Record<string, unknown>;
}

export interface OrchestratorMeta {
  pipeline: SpecialistStage[];
  stages: Array<{ stage: SpecialistStage; depends_on: SpecialistStage[] }>;
  note: string;
}

export interface AgentMeta {
  name: string;
  label: string;
  tools: string[];
  description: string;
}

export interface ToolMeta {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LoginResult {
  user: User;
  token: string;
}

/* ------------------------------------------------------------------ */
/* Tahap 4 — Denah & visualisasi                                      */
/* ------------------------------------------------------------------ */

export type RoomCategory = 'living' | 'bedroom' | 'bathroom' | 'kitchen' | 'work' | 'circulation' | 'other';

export interface FloorRoom {
  key: string;
  label?: string;
  category?: RoomCategory;
  area: number;
  allocated_area?: number;
  area_source?: 'project_data' | 'derived';
  x: number;
  y: number;
  width: number;
  depth: number;
}

export interface FloorOpening {
  kind: 'door' | 'window';
  role?: string;
  orient: 'h' | 'v';
  coord: number;
  center: number;
  width: number;
  a: number;
  b: number;
  exterior?: boolean;
  from?: string | null;
  to?: string | null;
  room?: string | null;
  swing?: number;
  /** Dimensi & desain fisik dari Building Model (dipakai 3D + gambar kerja). */
  height_m?: number;
  sill_m?: number;
  panes?: number;
  rows?: number;
  design?: string;
}

export interface FloorPlan {
  id: number;
  project_id: number;
  floor_index: number;
  width_m: number;
  depth_m: number;
  ceiling_height_m: number;
  rooms: FloorRoom[];
  openings?: { doors: FloorOpening[]; windows: FloorOpening[] };
  entry_room?: string | null;
  is_custom: boolean;
  updated_at: string;
}

export interface FloorsResponse {
  project_id: number;
  building_type: string | null;
  land: { length: number | null; width: number | null; area: number | null };
  floors: FloorPlan[];
}

export interface AnalyzeResponse {
  analysis_id: number;
  status: string;
  poll_url: string;
}

/* ------------------------------------------------------------------ */
/* Fase 6 — AI Orchestrator                                            */
/* ------------------------------------------------------------------ */

export type SpecialistStage =
  | 'house_planning'
  | 'cost_estimation'
  | 'budget_optimization'
  | 'quality_assurance';

/** Status hasil yang dipakai specialist dan orchestrator. */
export type SpecialistStatus = 'complete' | 'partial' | 'unavailable';

/** Satu sumber data yang menyertai hasil (AHSP, parameter, dokumen). */
export interface SpecialistSource {
  kind: string;
  id?: string;
  label?: string;
  detail?: Record<string, unknown>;
}

/** Langkah deterministik yang benar-benar dijalankan. */
export interface SpecialistCalculation {
  step: string;
  kind: string;
  value?: number | string | null;
  unit?: string | null;
  status?: string;
}

/** Status narasi LLM. Angka di narasi tidak pernah menjadi sumber kebenaran. */
export interface SpecialistLlm {
  attempted: boolean;
  status: 'ok' | 'unverified_numbers' | 'failed' | 'skipped';
  numbers_authoritative: boolean;
  unverified_numbers: number[];
}

export interface SpecialistOutput {
  agent: SpecialistStage;
  status: SpecialistStatus;
  summary: string;
  result: Record<string, unknown>;
  assumptions: string[];
  missing_information: string[];
  warnings: string[];
  sources: SpecialistSource[];
  next_actions: string[];
  calculations?: SpecialistCalculation[];
  narration?: string | null;
  llm?: SpecialistLlm;
}

export interface OrchestratorTimelineEntry {
  stage: SpecialistStage;
  status: SpecialistStatus | 'failed';
  duration_ms: number;
  summary: string;
}

export interface OrchestratorSummary {
  status: SpecialistStatus;
  summary: string;
  stages_run: SpecialistStage[];
  stages_skipped: SpecialistStage[];
  failures: Array<{ stage: SpecialistStage; error: string }>;
  assumptions: string[];
  missing_information: string[];
  warnings: string[];
  sources: SpecialistSource[];
  next_actions: string[];
  specialists: Record<string, { status: SpecialistStatus; summary: string; llm?: SpecialistLlm; calculations: number }>;
}

export interface BudgetSuggestion {
  kind?: string;
  title?: string;
  description?: string;
  estimate_total?: number | null;
  within_budget?: boolean;
  remaining?: number | null;
  utilization_pct?: number | null;
  gap_amount?: number | null;
  required_budget?: number | null;
  scenario?: { floors?: number | null; building_area_m2?: number | null };
  room_adjustments?: Array<{
    action?: string;
    room?: string;
    area_m2?: number | null;
    description?: string;
  }>;
}

export interface BudgetConsultation {
  engine?: string;
  status?: 'sufficient' | 'insufficient' | 'unavailable' | 'error' | string;
  summary?: string;
  budget?: { nominal?: number; source?: string; formatted?: string };
  assessment?: {
    status?: string;
    estimate?: number | null;
    remaining?: number | null;
    over_budget?: boolean | null;
    utilization_pct?: number | null;
    building_area_m2?: number | null;
    floors?: number | null;
    cost_per_m2?: number | null;
    volume_source?: string;
  };
  land?: {
    area_m2?: number | null;
    length_m?: number | null;
    width_m?: number | null;
    footprint_m2?: number | null;
    footprint_to_land_ratio?: number | null;
    within_land?: boolean | null;
    kdb_limit?: null;
    note?: string;
  };
  suggestions?: BudgetSuggestion[];
  assumptions?: string[];
  warnings?: string[];
  limitations?: string[];
  error?: string;
}

export interface OrchestratorResult extends OrchestratorSummary {
  conversation_id: number;
  timeline: OrchestratorTimelineEntry[];
  results: Partial<Record<SpecialistStage, SpecialistOutput>>;
  budget_consultation?: BudgetConsultation | null;
}

export interface OrchestratorRunSummary {
  id: number;
  message: string | null;
  stages: SpecialistStage[];
  status: SpecialistStatus | string;
  specialists: Record<string, { status: SpecialistStatus; summary: string }>;
  error: Array<{ stage: SpecialistStage; error: string }> | null;
  created_at: string;
  completed_at: string | null;
}

export interface OrchestratorRequest {
  message?: string;
  stages?: SpecialistStage[];
  run_all?: boolean;
  conversation_id?: number;
  narrate?: boolean;
  planning?: Record<string, unknown>;
  cost?: Record<string, unknown>;
  optimization?: Record<string, unknown>;
  qa?: Record<string, unknown>;
}

/* ---------------------------- Engineering Engine -------------------------- */

export interface EngineeringModelSummary {
  levels?: number;
  grid_x?: number;
  grid_y?: number;
  columns?: number;
  beams?: number;
  slabs?: number;
  foundations?: number;
  load_cases?: string[];
  materials?: number;
  sections?: number;
  [key: string]: unknown;
}

export interface EngineeringModel {
  schema?: string;
  status?: string;
  summary?: EngineeringModelSummary;
  required_data?: string[];
  grid?: { x?: Array<{ id: string; coordinate_m: number }>; y?: Array<{ id: string; coordinate_m: number }> };
  materials?: Array<Record<string, unknown>>;
  sections?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface EngineeringInputField {
  field: string;
  required?: boolean;
  note?: string;
}

export interface EngineeringInputGroup {
  id: string;
  label: string;
  status: 'provided' | 'missing' | 'optional';
  items: EngineeringInputField[];
}

export interface EngineeringInputDraft {
  saved: boolean;
  input: Record<string, unknown> | null;
  geometry?: {
    project_id?: number | null;
    project_name?: string | null;
    levels?: Array<{ id: string; floor_index?: number | null; elevation_m: number; height_m?: number | null }>;
    grid?: { x?: Array<{ id: string; coordinate_m: number }>; y?: Array<{ id: string; coordinate_m: number }> };
    counts?: Record<string, number>;
    frames?: Array<{
      axis: 'x' | 'y';
      line: string;
      level_ids?: string[];
      column_count?: number;
      beam_count?: number;
      column_ids?: string[];
      beam_ids?: string[];
      spans_m?: number[];
      heights_m?: number[];
    }>;
    spans_m?: number[];
    column_heights_m?: number[];
  };
  groups?: EngineeringInputGroup[];
  required_data?: string[];
  completeness?: { required_groups?: string[]; complete?: boolean };
  input_signature?: string | null;
  updated_at?: string | null;
  note?: string;
}

export interface EngineeringRecordSummary {
  present?: boolean;
  result?: EngineeringPipelineResult | null;
  revision?: number | null;
  status?: string | null;
  stale?: boolean | null;
  geometry_stale?: boolean | null;
  input_stale?: boolean | null;
  stale_reasons?: string[];
  generated_at?: string | null;
  source?: string | null;
  drawing_basis?: string;
  bridge_status?: string | null;
  counts?: {
    total?: number;
    calculated?: number;
    requires_data?: number;
    design_check_failed?: number;
    section_insufficient?: number;
    not_designed?: number;
  } | null;
  record?: Record<string, unknown> | null;
  history?: EngineeringRecordSummary[];
}

export interface EngineeringConflict {
  severity?: string;
  code?: string;
  message?: string;
  element?: string | null;
  floor_index?: number | null;
  details?: unknown;
}

export interface EngineeringCoordination {
  engine?: string;
  status?: string;
  counts?: { total?: number; error?: number; warning?: number; by_category?: Record<string, number> };
  conflicts?: EngineeringConflict[];
  mep?: {
    summary?: { electrical_points?: number; plumbing_fixtures?: number; shafts?: number };
    electrical_load?: { connected_load_kVA?: number; supply_capacity_kVA?: number; utilization?: number; ok?: boolean } | null;
    required_data?: string[];
  };
  specifications?: Array<Record<string, unknown>>;
  required_data?: string[];
  safety_verified?: boolean;
  [key: string]: unknown;
}

export interface EngineeringDesignMember {
  element?: string;
  design_kind?: string;
  source_element_id?: string | null;
  status?: string;
  demand_source?: string;
  demand_used?: Record<string, unknown>;
  outputs?: Record<string, unknown> | null;
  issues?: EngineeringConflict[];
  required_data?: string[];
  standard_reference?: string;
  safety_verified?: boolean;
  [key: string]: unknown;
}

export interface EngineeringPipelineResult {
  engine?: string;
  status?: string;
  stage_status?: Record<string, string>;
  building_model?: {
    schema?: string;
    status?: string;
    summary?: EngineeringModelSummary;
    required_data?: string[];
    validation?: Record<string, unknown>;
  };
  coordination?: EngineeringCoordination;
  analysis?: {
    status?: string;
    solver_error?: { code?: string; message?: string } | null;
    analysis_input?: {
      combination_plan?: {
        load_cases?: string[];
        combinations_used?: string[];
        envelope_basis?: string;
      } | null;
    };
    validation?: { counts?: { fail?: number; warning?: number; info?: number }; status?: string };
    results?: Record<string, unknown> | null;
    design?: { status?: string; members?: EngineeringDesignMember[] } | null;
    [key: string]: unknown;
  } | null;
  design?: {
    status?: string;
    members?: EngineeringDesignMember[];
    summary?: Record<string, number>;
  };
  engineering_record?: {
    present?: boolean;
    saved?: boolean;
    revision?: number | null;
    status?: string | null;
    stale?: boolean | null;
    drawing_basis?: string;
    counts?: {
      total?: number;
      calculated?: number;
      requires_data?: number;
      design_check_failed?: number;
      section_insufficient?: number;
      not_designed?: number;
    } | null;
    error?: string;
  } | null;
  drawings?: {
    status?: string;
    sheet_count?: number | null;
    sheet_ids?: string[];
    error?: string;
    drawing_basis?: { type?: string; revision?: number | null; stale?: boolean | null; applied?: boolean; document_status?: string } | null;
  } | null;
  cost?: { status?: string; total?: number | null; error?: string } | null;
  failures?: Array<Record<string, unknown>>;
  required_data?: string[];
  narration?: {
    status?: string;
    narration?: string | null;
    source_of_truth?: boolean;
    verified_numbers?: boolean;
    unverified_numbers?: string[];
    error?: string;
  };
  safety_verified?: boolean;
  standard_compliance?: string;
  [key: string]: unknown;
}
