import { expect } from 'chai';
import { Evaluator } from '../src/cnp/Evaluator';
import { EvaluationCriteria, ProposalMessage, ServiceRequirement, CnpStage } from '@black-river/core';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeProposal(
  id: string,
  priceUsdc: string,
  mobilizationMin: number,
  pastPerformance: number
): ProposalMessage {
  return {
    messageId: `msg-${id}`,
    conversationId: 'conv-001',
    stage: CnpStage.BID_SUBMISSION,
    senderId: id,
    recipientId: 'broker',
    timestamp: new Date().toISOString(),
    payload: {
      type: 'PROPOSAL',
      requirementId: 'REQ-001',
      proposalId: `prop-${id}`,
      producerId: id,
      price: {
        totalUsdc: priceUsdc,
        breakdown: [{ description: 'service', amountUsdc: priceUsdc }],
      },
      availability: {
        startAt: new Date().toISOString(),
        endAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
        mobilizationTimeMinutes: mobilizationMin,
      },
      capabilities: {
        droneModels: ['DJI Matrice 300'],
        maxFlightTimeMinutes: 55,
        sensorTypes: ['CAMERA', 'THERMAL'],
        pastPerformanceScore: pastPerformance,
        certificationsHeld: ['FAA Part 107'],
      },
      proposalExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    },
  };
}

const requirement: ServiceRequirement = {
  requirementId: 'REQ-001',
  serviceType: 'DRONE_SURVEILLANCE',
  location: { lat: 44.47, lng: -73.21, radiusMeters: 500 },
  locationDescription: '123 Main St, Burlington VT',
  durationHours: 8,
  coverageFrequencyMinutes: 30,
  startNotBefore: new Date().toISOString(),
  startNotAfter: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  budgetCeilingUsdc: '500.00',
  deliverables: [{ type: 'VIDEO', description: 'HD video' }],
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Evaluator', () => {
  describe('constructor', () => {
    it('throws if weights do not sum to 1.0', () => {
      expect(() => new Evaluator({
        priceWeight: 0.5,
        availabilityWeight: 0.5,
        pastPerformanceWeight: 0.5,
      })).to.throw('sum to 1.0');
    });

    it('accepts weights that sum to 1.0', () => {
      expect(() => new Evaluator({
        priceWeight: 0.4,
        availabilityWeight: 0.3,
        pastPerformanceWeight: 0.3,
      })).not.to.throw();
    });
  });

  describe('evaluate', () => {
    const balanced: EvaluationCriteria = {
      priceWeight: 0.4,
      availabilityWeight: 0.3,
      pastPerformanceWeight: 0.3,
    };

    it('returns all proposals scored', () => {
      const evaluator = new Evaluator(balanced);
      const proposals = [
        makeProposal('alpha', '380.00', 60, 0.72),
        makeProposal('beta', '420.00', 30, 0.91),
        makeProposal('gamma', '490.00', 15, 0.95),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      expect(scored).to.have.length(3);
      expect(scored.every(s => !s.disqualified)).to.be.true;
    });

    it('best score is ranked first', () => {
      const evaluator = new Evaluator(balanced);
      const proposals = [
        makeProposal('alpha', '380.00', 60, 0.72),
        makeProposal('beta', '420.00', 30, 0.91),
        makeProposal('gamma', '490.00', 15, 0.95),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      for (let i = 0; i < scored.length - 1; i++) {
        expect(scored[i].score).to.be.gte(scored[i + 1].score);
      }
    });

    it('disqualifies proposals over budget', () => {
      const evaluator = new Evaluator(balanced);
      const proposals = [
        makeProposal('cheap', '499.00', 30, 0.8),
        makeProposal('over', '501.00', 30, 0.8),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      const over = scored.find(s => s.proposal.payload.producerId === 'over')!;
      expect(over.disqualified).to.be.true;
      expect(over.disqualificationReason).to.equal('PRICE_EXCEEDED_BUDGET');
    });

    it('disqualified proposals rank last', () => {
      const evaluator = new Evaluator(balanced);
      const proposals = [
        makeProposal('over', '600.00', 15, 0.99),  // over budget but great otherwise
        makeProposal('cheap', '300.00', 120, 0.60),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      expect(scored[0].proposal.payload.producerId).to.equal('cheap');
      expect(scored[1].proposal.payload.producerId).to.equal('over');
    });

    it('disqualifies below minimum past performance', () => {
      const strict: EvaluationCriteria = {
        priceWeight: 0.4,
        availabilityWeight: 0.3,
        pastPerformanceWeight: 0.3,
        minimumPastPerformanceScore: 0.80,
      };
      const evaluator = new Evaluator(strict);
      const proposals = [
        makeProposal('good', '400.00', 30, 0.85),
        makeProposal('low-perf', '350.00', 30, 0.70), // below minimum
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      const lowPerf = scored.find(s => s.proposal.payload.producerId === 'low-perf')!;
      expect(lowPerf.disqualified).to.be.true;
      expect(lowPerf.disqualificationReason).to.equal('BELOW_MINIMUM_PAST_PERFORMANCE');
    });

    it('returns empty array for no proposals', () => {
      const evaluator = new Evaluator(balanced);
      const scored = evaluator.evaluate([], requirement);
      expect(scored).to.have.length(0);
    });

    it('single proposal scores without error', () => {
      const evaluator = new Evaluator(balanced);
      const scored = evaluator.evaluate(
        [makeProposal('solo', '300.00', 30, 0.80)],
        requirement
      );
      expect(scored[0].score).to.be.within(0, 1);
      expect(scored[0].disqualified).to.be.false;
    });

    it('price-heavy criteria favors cheapest qualified proposal', () => {
      const priceHeavy: EvaluationCriteria = {
        priceWeight: 0.8,
        availabilityWeight: 0.1,
        pastPerformanceWeight: 0.1,
      };
      const evaluator = new Evaluator(priceHeavy);
      const proposals = [
        makeProposal('cheap', '300.00', 120, 0.60),
        makeProposal('expensive', '490.00', 15, 0.99),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      expect(scored[0].proposal.payload.producerId).to.equal('cheap');
    });

    it('quality-heavy criteria favors best past performance', () => {
      const qualityHeavy: EvaluationCriteria = {
        priceWeight: 0.1,
        availabilityWeight: 0.1,
        pastPerformanceWeight: 0.8,
      };
      const evaluator = new Evaluator(qualityHeavy);
      const proposals = [
        makeProposal('cheap-low', '300.00', 30, 0.60),
        makeProposal('expensive-high', '490.00', 30, 0.99),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      expect(scored[0].proposal.payload.producerId).to.equal('expensive-high');
    });

    it('all proposals over budget returns all disqualified', () => {
      const evaluator = new Evaluator(balanced);
      const proposals = [
        makeProposal('a', '600.00', 30, 0.8),
        makeProposal('b', '700.00', 30, 0.9),
      ];
      const scored = evaluator.evaluate(proposals, requirement);
      expect(scored.every(s => s.disqualified)).to.be.true;
    });
  });
});
