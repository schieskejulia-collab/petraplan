import { currentAccessToken } from "../lib/bridge-auth";

const BASE = "/api";

export interface BusinessProfile {
  business_name: string;
  industry: string;
  team_size?: number | null;
  tools?: string[];
  workflows?: string | null;
  repeated_tasks?: string | null;
  time_wasters?: string | null;
  top_priority?: string | null;
  desired_outcome?: string | null;
  premium_active?: boolean;
  user_yes_for_automation?: boolean;
}

export interface AnalysisResult {
  summary: string;
  insights: string[];
  risks: string[];
  opportunities: string[];
  recommendations: string[];
  automation_allowed: boolean;
  note: string;
}

export interface HistoryItem {
  id: number;
  created_at: string;
  business_name: string;
  industry: string;
  source: string;
}

export type ReleaseStatus = "trusted" | "blocked" | "revoked" | "superseded" | "exception" | null;

export interface ReleaseGateDecision {
  effectiveStatus: ReleaseStatus;
  shouldTransition: boolean;
  reason: string;
  validationIsPassing: boolean;
  exceptionIsDocumented: boolean;
}

export interface ReviewTruth {
  session_id: string | null;
  reviewer_id: string | null;
  reviewer_type: string | null;
  reviewer_authorized: boolean | null;
  authorization_level: string | null;
  evidence_checked: boolean;
  evidence_reference_ids: string[];
  criteria_checked: boolean;
  criterion_result_ids: string[];
  decision: string | null;
  reason: string | null;
  decided_at: string | null;
  runtime_log_id: string | null;
  resolution_id: string | null;
  validation_result_id: string | null;
  complete: boolean;
  missing: string[];
}

export interface CaseListItem {
  id: string;
  created_at: string;
  title: string;
  category: string;
  status: string;
  source_system: string | null;
  conflict_count: number;
  release_status: ReleaseStatus;
}

export type RdfObject =
  | { kind: "resource"; value: string }
  | { kind: "literal"; value: unknown };

export interface RdfStatement {
  subject: string;
  predicate: string;
  object: RdfObject;
  evidence_basis: string;
}

export interface ProvLink {
  subject: string;
  predicate: "prov:wasDerivedFrom" | "prov:wasAttributedTo" | "prov:wasInfluencedBy" | "prov:wasGeneratedBy";
  object: string;
  evidence_basis: string;
}

export interface RdfProvReadModel {
  mode: "READ_ONLY_PROJECTION";
  record_id: string;
  rdf: { statements: RdfStatement[] };
  prov: { links: ProvLink[] };
  guard_rails: string[];
}

export interface InvoiceCaseSnapshot {
  snapshotId: string;
  validationId: string;
  createdAt: string;
  current: boolean;
  syntax: string | null;
  number: string | null;
  payable: { value: string; currency: string | null; path: string } | null;
  exception?: {
    requestId: string; requestedBy: string; reason: string; evidenceReference: string; purpose: string;
    status: "PENDING" | "APPROVED" | "REJECTED";
    decisionReason: string | null; decidedBy: string | null; validationId: string | null;
    usable: boolean;
  };
  pdfComparison: { status: string; sha256: string; candidates: Array<{ page: number; amount: string | null }> } | null;
  /** Presence blocks legacy exceptions even when stored proof cannot be established. */
  strictHybrid?: {
    proofBound: boolean;
    pdfaAccepted: boolean;
    hybridMatched: boolean;
    reportSha256: string | null;
  } | null;
  proof: {
    engine: string | null;
    scenario: string | null;
    accepted: boolean;
    validatorDecision?: string | null;
    reportContractStatus?: string | null;
    executionFailed?: boolean;
    sourceSha256: string;
    reportSha256: string;
    messages: Array<{ code: string | null; level: string | null; text: string | null }>;
  } | null;
}

export interface CaseTrace {
  invoice?: { snapshots: InvoiceCaseSnapshot[] };
  id: string;
  title: string;
  category: string;
  status: string;
  created_at: string;
  source: {
    record: Record<string, unknown>;
    ingestion: Record<string, unknown> | null;
  };
  semantic: {
    meaning: string;
    metadata: Record<string, unknown>;
    extracted_schema: Record<string, unknown> | null;
  };
  conflict: {
    conflicts: Array<Record<string, unknown>>;
    sources: Array<Record<string, unknown>>;
  };
  execution: { operations: Array<Record<string, unknown>> };
  runtime: { observations: Array<Record<string, unknown>> };
  representation: { evidence: Array<Record<string, unknown>> };
  address_layer: {
    addresses: Array<Record<string, unknown>>;
    observations?: Array<Record<string, unknown>>;
    candidates: Array<Record<string, unknown>>;
    links: Array<Record<string, unknown>>;
    history: Array<Record<string, unknown>>;
  };
  resolution: {
    records: Array<Record<string, unknown>>;
    logs: Array<Record<string, unknown>>;
    status: Array<Record<string, unknown>>;
  };
  validation: {
    results: Array<Record<string, unknown>>;
    authoritative: Record<string, unknown> | null;
  };
  review: {
    records: Array<Record<string, unknown>>;
    sessions: Array<Record<string, unknown>>;
    criteria: Array<Record<string, unknown>>;
    decisions: Array<Record<string, unknown>>;
    logs: Array<Record<string, unknown>>;
    status_history: Array<Record<string, unknown>>;
    current: ReviewTruth | null;
  };
  release: {
    certificates: Array<Record<string, unknown>>;
    logs: Array<Record<string, unknown>>;
    status_history: Array<Record<string, unknown>>;
    effective_status: ReleaseStatus;
    gate: ReleaseGateDecision | null;
  };
  rdf_prov?: RdfProvReadModel;
}

async function parseError(res: Response): Promise<Error> {
  const body = await res.json().catch(() => ({}));
  const message = body.error ?? body.detail ?? `HTTP ${res.status}`;
  return new Error(String(message));
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await parseError(res);
  return res.json();
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw await parseError(res);
  return res.json();
}

async function authenticatedGet<T>(path: string): Promise<T> {
  const token = await currentAccessToken();
  if (!token) throw new Error("Authentication required");

  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await parseError(res);
  return res.json();
}

export const milaApi = {
  analyze: (profile: BusinessProfile) => post<AnalysisResult>("/analyze", profile),
  aiAnalyze: (profile: BusinessProfile) => post<AnalysisResult>("/ai-analyze", profile),

  aiAnalyzeStream: async (profile: BusinessProfile): Promise<ReadableStreamDefaultReader<Uint8Array>> => {
    const res = await fetch(`${BASE}/ai-analyze/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    if (!res.ok || !res.body) throw new Error(`Stream failed: HTTP ${res.status}`);
    return res.body.getReader();
  },

  history: (limit = 20, offset = 0) =>
    get<{ items: HistoryItem[]; limit: number; offset: number }>(`/history?limit=${limit}&offset=${offset}`),
  historyItem: (id: number) => get<HistoryItem & { input_json: unknown; output_json: unknown }>(`/history/${id}`),
  deleteHistory: async (id: number): Promise<void> => {
    const res = await fetch(`${BASE}/history/${id}`, { method: "DELETE" });
    if (!res.ok) throw await parseError(res);
  },

  cases: (limit = 20, offset = 0) =>
    authenticatedGet<{ items: CaseListItem[]; limit: number; offset: number }>(`/cases?limit=${limit}&offset=${offset}`),
  caseTrace: (recordId: string) => authenticatedGet<CaseTrace>(`/cases/${encodeURIComponent(recordId)}`),

  health: () => get<{ status: string; version?: string }>("/health"),
};
