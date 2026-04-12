import {
  ProposalMessage,
  ServiceRequirement,
  EvaluationCriteria,
  ScoredProposal,
} from '@black-river/core';

/**
 * Evaluator — Pure business logic for scoring and ranking producer proposals.
 * No I/O. No chain calls. Fully deterministic for a given input set.
 */
export class Evaluator {
  constructor(private readonly criteria: EvaluationCriteria) {
    const sum = criteria.priceWeight + criteria.availabilityWeight + criteria.pastPerformanceWeight;
    if (Math.abs(sum - 1.0) > 0.001) {
      throw new Error(
        `EvaluationCriteria weights must sum to 1.0, got ${sum.toFixed(3)}`
      );
    }
  }

  /**
   * Score and rank a set of proposals against a service requirement.
   * Returns proposals sorted by score descending (best first).
   * Disqualified proposals are included but ranked last.
   */
  evaluate(proposals: ProposalMessage[], requirement: ServiceRequirement): ScoredProposal[] {
    const budgetCents = this.parseUsdc(requirement.budgetCeilingUsdc);
    const prices = proposals
      .map(p => this.parseUsdc(p.payload.price.totalUsdc))
      .filter(p => p <= budgetCents);

    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const maxPrice = prices.length > 0 ? Math.max(...prices) : 1;

    const scored: ScoredProposal[] = proposals.map(proposal => {
      const price = this.parseUsdc(proposal.payload.price.totalUsdc);
      const caps = proposal.payload.capabilities;

      // Disqualification checks
      if (price > budgetCents) {
        return {
          proposal,
          score: 0,
          priceScore: 0,
          availabilityScore: 0,
          pastPerformanceScore: 0,
          disqualified: true,
          disqualificationReason: 'PRICE_EXCEEDED_BUDGET',
        };
      }

      if (
        this.criteria.minimumPastPerformanceScore !== undefined &&
        caps.pastPerformanceScore < this.criteria.minimumPastPerformanceScore
      ) {
        return {
          proposal,
          score: 0,
          priceScore: 0,
          availabilityScore: 0,
          pastPerformanceScore: 0,
          disqualified: true,
          disqualificationReason: 'BELOW_MINIMUM_PAST_PERFORMANCE',
        };
      }

      if (this.criteria.requireAllDeliverables) {
        const requiredTypes = new Set(requirement.deliverables.map(d => d.type));
        const producerSensors = new Set(caps.sensorTypes.map(s => s.toUpperCase()));
        const hasAllDeliverables = [...requiredTypes].every(type => {
          if (type === 'VIDEO' || type === 'PHOTO_SET') return producerSensors.has('CAMERA') || producerSensors.has('RGB');
          if (type === 'THERMAL_MAP') return producerSensors.has('THERMAL');
          if (type === 'REPORT') return true;
          return true;
        });
        if (!hasAllDeliverables) {
          return {
            proposal,
            score: 0,
            priceScore: 0,
            availabilityScore: 0,
            pastPerformanceScore: 0,
            disqualified: true,
            disqualificationReason: 'MISSING_REQUIRED_CAPABILITIES',
          };
        }
      }

      // Price score: inverse normalized (lower price = higher score)
      const priceScore = maxPrice === minPrice
        ? 1.0
        : (maxPrice - price) / (maxPrice - minPrice);

      // Availability score: based on mobilization time (lower = better)
      // Score 1.0 for ≤30min mobilization, 0.0 for ≥240min
      const mobilization = proposal.payload.availability.mobilizationTimeMinutes;
      const availabilityScore = Math.max(0, Math.min(1, (240 - mobilization) / 210));

      // Past performance score: already normalized 0.0–1.0
      const pastPerformanceScore = Math.min(1.0, Math.max(0.0, caps.pastPerformanceScore));

      const score =
        this.criteria.priceWeight * priceScore +
        this.criteria.availabilityWeight * availabilityScore +
        this.criteria.pastPerformanceWeight * pastPerformanceScore;

      return {
        proposal,
        score,
        priceScore,
        availabilityScore,
        pastPerformanceScore,
        disqualified: false,
      };
    });

    // Sort: qualified proposals by score desc, then disqualified
    return scored.sort((a, b) => {
      if (a.disqualified && !b.disqualified) return 1;
      if (!a.disqualified && b.disqualified) return -1;
      if (b.score !== a.score) return b.score - a.score;
      // Tie-break by price asc, then proposalId for determinism
      const priceDiff = this.parseUsdc(a.proposal.payload.price.totalUsdc) -
                        this.parseUsdc(b.proposal.payload.price.totalUsdc);
      if (priceDiff !== 0) return priceDiff;
      return a.proposal.payload.proposalId.localeCompare(b.proposal.payload.proposalId);
    });
  }

  private parseUsdc(value: string): number {
    return Math.round(parseFloat(value) * 100); // cents to avoid float errors
  }
}
