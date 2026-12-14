export interface Line {
  text: string;
  evidenceId: string | null;
}
export interface Hypothesis {
  hypothesis: 'resistance' | 'quality' | 'storage';
  state: string;
  reason: string;
  evidence_ids: string[];
  metrics: Record<string, unknown> & { lines: { for: Line[]; against: Line[]; missing: Line[] } };
}
export interface Action {
  id: string;
  type: string;
  status: string;
  note: string | null;
  due_date: string;
  owner: string;
  batch_id: string | null;
  batch_number: string | null;
  /** For a recall: every facility that must acknowledge it. */
  facilities: { id: string; name: string }[] | null;
}
export interface CaseData {
  case: {
    id: string;
    product: string;
    owner: string;
    owner_id: string;
    status: string;
    public_note: string | null;
    is_antibiotic: boolean;
    antimalarial: boolean;
    window_start: string;
    window_end: string;
    is_synthetic: boolean;
  };
  facilities: { id: string; name: string }[];
  hypotheses: Hypothesis[];
  nextTest: string;
  actions: Action[];
  acks: { action_id: string; facility_id: string; acked_by: string; acked_at: string }[];
  blockers: { kind: string; detail: string }[];
  history: { at: string; actor: string; action: string }[];
  batches: { id: string; batch_number: string }[];
  people: { id: string; name: string; role: string }[];
  evidence: {
    id: string;
    kind: string;
    facility: string | null;
    confirmed_by: string | null;
    confirmed_at: string;
    confirmed_fields: Record<string, unknown> | null;
    is_synthetic: boolean;
  }[];
}
