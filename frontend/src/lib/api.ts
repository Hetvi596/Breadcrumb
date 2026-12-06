/** Typed client for the Breadcrumb API. The token is a local development credential (see README). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
export const TEAM_MODE = process.env.NEXT_PUBLIC_TEAM_MODE === "true";
export const API_TOKEN = process.env.NEXT_PUBLIC_API_TOKEN ?? "dev-local-token";
export const getToken = () => TEAM_MODE ? (typeof window === "undefined" ? "" : sessionStorage.getItem("breadcrumb_token") ?? "") : API_TOKEN;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${getToken()}`, ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, `Can't reach the Breadcrumb API at ${API_URL}. Start the backend and try again.`);
  }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      msg = typeof body.detail === "string" ? body.detail : msg;
    } catch { /* not json */ }
    if (res.status === 401 && TEAM_MODE && typeof window !== "undefined") {
      sessionStorage.removeItem("breadcrumb_token");
      window.location.assign("/login");
    }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  return (ct.includes("application/json") ? res.json() : res.text()) as Promise<T>;
}

export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export function streamUrl(path: string) {
  return `${API_URL}/api/v1${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(getToken())}`;
}

export async function download(path: string, filename: string) {
  const res = await fetch(`${API_URL}/api/v1${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, "Export failed.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------- types
export type Layer = "api" | "validation" | "business" | "data_access" | "models" | "reporting" | "test" | "other";

export interface RepoStats {
  files: number; modules: number; symbols: number; edges: number; data_flow_edges: number; layers: string[];
  languages: Record<string, number>; parse_errors: number; parse_coverage: number; data_paths: number;
  runtime: { executed: boolean; skipped_reason: string | null; observed_pairs: number; call_edges: number; call_edges_verified: number; error?: string | null };
}
export interface Repo {
  id: number; owner_id: number; name: string; source: string; url: string | null; trusted: boolean; status: string; default_branch: string; branch: string;
  languages: Record<string, number>; commit: string | null; pinned: boolean; can_execute: boolean;
  analysis: { id: number; status: string; stage: string; error: string | null; updated_at: string } | null;
  stats: RepoStats | null; last_analysis_at: string | null; tasks: Record<string, number>; created_at: string;
  branches?: string[]; history?: Array<{ id: number; status: string; stage: string; error: string | null; stats: RepoStats; created_at: string }>;
}
export interface Gate { order: number; gate: string; passed: boolean; detail: string; evidence: Record<string, unknown> }
export interface Task {
  id: number; key: string; title: string; category: string; status: string; path_length: number; required_layers: string[]; required_files: string[];
  difficulty: string; patch_lines: number; spec: { field?: string; scope?: string; arch_layers?: string[]; note?: string }; baseline_commit: string; generator: string;
  gates_passed: number; gates_total: number; repository_id: number;
  instruction?: string; expected_behavior?: string[]; expected_path?: string[]; layer_files?: Record<string, string[]>; gates?: Gate[];
  reference_patch?: string; hidden_tests?: string[];
}
export interface Agent { id: number; key: string; name: string; provider: string; model: string | null; is_ai_model: boolean; available: boolean; params: Record<string, string>; unavailable_reason: string | null }
export interface LayerResult { layer: string; passed: boolean; tests_passed: number; tests_total: number; files: string[] }
export interface Diagnosis { layer: string; files: string[]; never_opened?: string[]; read_not_edited?: string[]; explanation: string; evidence: string[] }
export interface Run {
  id: number; task_id: number; task_key: string; task_title: string; path_length: number;
  agent: { id: number; name: string; provider: string; model: string | null; is_ai_model: boolean };
  mode: "standard" | "graph_assisted"; status: string; stage: string; success: boolean | null; layer_score: number | null; regression_ok: boolean | null;
  tampering: string[]; error: string | null; created_at: string; started_at: string | null; finished_at: string | null; layers: LayerResult[];
  metrics?: Record<string, unknown> & { files_read?: string[]; files_edited?: string[]; required_files_missed?: string[]; tool_calls?: number; duration_s?: number; hidden_tests_passed?: number; hidden_tests_total?: number; regression_passed?: number; regression_total?: number; layers_passed?: number; layers_total?: number; tokens_in?: number | null; tokens_out?: number | null; cost_usd?: number | null };
  diagnosis?: Diagnosis[]; config?: Record<string, unknown>; required_layers?: string[]; required_files?: string[]; expected_path?: string[];
  layer_files?: Record<string, string[]>; tests?: Array<{ suite: string; name: string; layer: string | null; passed: boolean; message: string }>;
}
export interface AgentEvent { id: number; seq: number; ts: string; action: string; tool: string; path: string | null; symbol: string | null; result: string; ok: boolean; has_diff: boolean }
export interface DataPath { id: number; entity: string; nodes: string[]; files: string[]; layers: string[]; support: string; score: number }
export interface Overview {
  repo: Repo; path: DataPath | null; capsules: Array<{ layer: string; label: string; files: string[] }>; snippets: Array<{ file: string; code: string }>;
  latest_task: Task | null; latest_run: Run | null;
  agents: Array<{ name: string; runs: number; successes: number; layers_passed: number; layers_total: number; is_ai_model: boolean }>;
  insight: { weakest: { layer: string; failure_rate: number; runs: number; most_missed_file: string | null; most_missed_count: number } | null; recommendations: Array<{ title: string; detail: string }>; scope: { runs_in_scope: number; ai_model_runs: number; fixture_runs: number; note: string | null } };
}

export const LAYER_LABEL: Record<string, string> = {
  api: "API", validation: "Validation", business: "Business logic", data_access: "Data access", database: "Database", models: "Models",
  reporting: "Reporting", test: "Tests", other: "Other", integration: "Integration",
};
