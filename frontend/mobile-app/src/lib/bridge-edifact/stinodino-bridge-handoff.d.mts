/** Type boundary for the existing byte-identical StinoDino fixture handoff. */
export type StinoDinoCandidate = {
  address: string;
  lineId: string | null;
  rawValue: string | null;
  parsedNumber: number | null;
  rawUnit: string | null;
  qualifier: string;
  meaning: 'unconfirmed';
  evidence: Array<{ sourceId: string; segmentIndex: number; kind: 'source_observation' }>;
  claimStatus: 'candidate_only';
};
export type StinoDinoFinding = { code: string; state: 'BLOCKED' | 'NEEDS_CONFIRMATION'; segment?: number };
export function proposeStinoDinoBridgeHandoff(raw: string, options?: { sourceId?: string }): {
  candidates: StinoDinoCandidate[];
  findings: StinoDinoFinding[];
  ingestionState: 'BLOCKED' | 'NEEDS_CONFIRMATION';
  releaseAllowed: false;
  releaseAuthority: 'none';
  persisted: false;
};
