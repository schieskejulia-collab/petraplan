export type ReviewOutcome = "passed" | "error" | "undecidable" | "not_evaluated";
export type ReviewRequest = {
  profileId: string;
  service: string;
  headersJson: string;
  itemsJson: string;
  retrievalJson?: string;
};
export type Assessment = Readonly<{
  ruleId: string;
  ruleInstance: string;
  outcome: ReviewOutcome;
  code: string;
  locations: readonly string[];
  related: readonly string[];
  observed: Readonly<Record<string, unknown>>;
  basis: Readonly<{
    profileId: string;
    profileVersion: string;
    profileSha256: string;
    sourceHashes: Readonly<Record<string, string>>;
    sourceIdentityVerified: false;
  }>;
}>;
export type CaptureCoverage = Readonly<{
  state: "complete" | "ordered_prefix" | "unknown";
  reason: string;
  cutoff?: readonly string[];
  requestIds?: readonly string[];
  conditionalOnDeclaredCapture: true;
  independentlyVerified: false;
}>;
export type OrderReview = Readonly<{
  engineVersion: "profiled-order-review-v1";
  profile: Readonly<{ id: string; version: string; sha256: string; purpose: "test-only"; evidenceReferences: readonly string[]; binding: "pinned_application_registry" }> | null;
  sourceHashes: Readonly<Record<string, string>>;
  contractProblems: readonly Readonly<{ code: string }>[];
  assessments: readonly Assessment[];
  findings: readonly Assessment[];
  coverage: Readonly<{
    headers: CaptureCoverage;
    items: CaptureCoverage;
    orders: readonly Readonly<{ key: readonly string[]; headerIndices: readonly number[]; state: "complete" | "unknown"; conditionalOnDeclaredCapture: true; independentlyVerified: false }>[];
  }> | null;
  sourceSnapshot: unknown;
  summary?: Readonly<{ errors: number; undecidable: number; notEvaluated: number }>;
  canonicalRecord: null;
  sourceIdentityVerified: false;
  releaseAuthority: "none";
  writePolicy: "forbidden";
}>;
/** Registry is installed by application code; runtime validates unknown descriptors. */
export function createOrderValidator(profileRegistry: readonly unknown[]): Readonly<{
  evaluate(request: ReviewRequest): OrderReview;
}>;
export function parseReviewJson(raw: string): unknown;
