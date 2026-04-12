import { ProposalMessage } from '../cnp/messages';

export interface EvaluationCriteria {
  priceWeight: number;           // 0.0–1.0
  availabilityWeight: number;    // 0.0–1.0
  pastPerformanceWeight: number; // 0.0–1.0
  // Weights must sum to 1.0 — validated at BrokerAgent construction
  minimumPastPerformanceScore?: number; // Disqualify proposals below this threshold
  requireAllDeliverables?: boolean;     // Reject proposals that don't cover all required deliverables
}

export interface ScoredProposal {
  proposal: ProposalMessage;
  score: number;              // 0.0–1.0 composite weighted score
  priceScore: number;
  availabilityScore: number;
  pastPerformanceScore: number;
  disqualified: boolean;
  disqualificationReason?: string;
}
