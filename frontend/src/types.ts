/** Tipe data bersama untuk seluruh frontend. */

export type Role = 'user' | 'admin';

export interface User {
  id: number;
  name: string;
  email: string;
  student_id?: string | null;
  institution?: string | null;
  level?: string | null;
  is_verified: boolean;
  role: Role;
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
  confidence?: number;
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
  base_url: string;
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

export interface OrchestratorResult extends OrchestratorSummary {
  conversation_id: number;
  timeline: OrchestratorTimelineEntry[];
  results: Partial<Record<SpecialistStage, SpecialistOutput>>;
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
