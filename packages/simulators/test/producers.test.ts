import chai, { expect } from 'chai';
import chaiAsPromised from 'chai-as-promised';
chai.use(chaiAsPromised);
import { AlphaProducer, BetaProducer, GammaProducer } from '../src';
import { TaskAnnouncementMessage, AwardMessage, CnpStage } from '@black-river/core';

function makeAnnouncement(): TaskAnnouncementMessage {
  return {
    messageId: 'msg-001',
    conversationId: 'conv-001',
    stage: CnpStage.TASK_ANNOUNCEMENT,
    senderId: 'broker',
    recipientId: 'ALL_PRODUCERS',
    timestamp: new Date().toISOString(),
    payload: {
      type: 'TASK_ANNOUNCEMENT',
      requirement: {
        requirementId: 'REQ-001',
        serviceType: 'DRONE_SURVEILLANCE',
        location: { lat: 44.47, lng: -73.21, radiusMeters: 300 },
        locationDescription: '1 Main St, Burlington VT',
        durationHours: 8,
        coverageFrequencyMinutes: 30,
        startNotBefore: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        startNotAfter: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        budgetCeilingUsdc: '500.00',
        deliverables: [
          { type: 'VIDEO', description: 'HD video' },
          { type: 'PHOTO_SET', description: 'Photo set' },
        ],
      },
      deadlineForProposals: new Date(Date.now() + 5000).toISOString(),
      evaluationCriteria: {
        priceWeight: 0.4,
        availabilityWeight: 0.3,
        pastPerformanceWeight: 0.3,
      },
    },
  };
}

function makeAward(producerId: string): AwardMessage {
  return {
    messageId: 'msg-002',
    conversationId: 'conv-001',
    stage: CnpStage.AWARD,
    senderId: 'broker',
    recipientId: producerId,
    timestamp: new Date().toISOString(),
    payload: {
      type: 'AWARD',
      requirementId: 'REQ-001',
      proposalId: 'prop-001',
      producerId,
      contractAddress: '0x1234567890123456789012345678901234567890',
      escrowTxHash: '0xabcd',
      executionDeadline: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    },
  };
}

const TEST_ADDRESS = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

const producers = [
  { name: 'AlphaProducer', create: () => new AlphaProducer(TEST_ADDRESS, 10) },
  { name: 'BetaProducer',  create: () => new BetaProducer(TEST_ADDRESS, 10) },
  { name: 'GammaProducer', create: () => new GammaProducer(TEST_ADDRESS, 10) },
];

for (const { name, create } of producers) {
  describe(name, () => {
    let producer: ReturnType<typeof create>;

    beforeEach(() => { producer = create(); });

    it('has a stable producerId', () => {
      expect(producer.producerId).to.be.a('string').with.length.greaterThan(0);
    });

    it('responds to announcement with a valid proposal', async () => {
      const announcement = makeAnnouncement();
      const proposal = await producer.receiveAnnouncement(announcement);

      expect(proposal).to.not.be.null;
      expect(proposal!.payload.type).to.equal('PROPOSAL');
      expect(proposal!.payload.producerId).to.equal(producer.producerId);
      expect(proposal!.payload.price.totalUsdc).to.match(/^\d+\.\d{2}$/);
      expect(proposal!.payload.capabilities.pastPerformanceScore).to.be.within(0, 1);
      expect(proposal!.conversationId).to.equal(announcement.conversationId);
    });

    it('proposal price has breakdown summing to total', async () => {
      const proposal = await producer.receiveAnnouncement(makeAnnouncement());
      const total = parseFloat(proposal!.payload.price.totalUsdc);
      const sum = proposal!.payload.price.breakdown
        .reduce((acc, item) => acc + parseFloat(item.amountUsdc), 0);
      expect(Math.abs(total - sum)).to.be.lessThan(0.02); // Allow for rounding
    });

    it('accepts an award without throwing', async () => {
      await producer.receiveAnnouncement(makeAnnouncement());
      await expect(producer.receiveAward(makeAward(producer.producerId))).to.not.be.rejected;
    });

    it('reports delivery after receiving award', async () => {
      await producer.receiveAnnouncement(makeAnnouncement());
      await producer.receiveAward(makeAward(producer.producerId));

      const report = await producer.reportDelivery();
      expect(report.payload.type).to.equal('DELIVERY_REPORT');
      expect(report.payload.producerId).to.equal(producer.producerId);
      expect(report.payload.evidenceUri).to.include(producer.producerId);
      expect(report.payload.deliverables).to.have.length.greaterThan(0);
    });

    it('throws if reportDelivery called before receiveAward', async () => {
      await expect(producer.reportDelivery()).to.be.rejectedWith('receiveAward');
    });

    it('accepts rejection without throwing', async () => {
      await expect(producer.receiveRejection({
        messageId: 'msg-003',
        conversationId: 'conv-001',
        stage: CnpStage.BID_SUBMISSION,
        senderId: 'broker',
        recipientId: producer.producerId,
        timestamp: new Date().toISOString(),
        payload: {
          type: 'REJECTION',
          requirementId: 'REQ-001',
          proposalId: 'prop-001',
          reason: 'OUTSCORED',
        },
      })).to.not.be.rejected;
    });
  });
}

describe('Producer price differentiation', () => {
  it('Alpha is cheapest, Gamma is most expensive', async () => {
    const announcement = makeAnnouncement();
    const alpha = new AlphaProducer(TEST_ADDRESS, 10);
    const beta = new BetaProducer(TEST_ADDRESS, 10);
    const gamma = new GammaProducer(TEST_ADDRESS, 10);

    const [ap, bp, gp] = await Promise.all([
      alpha.receiveAnnouncement(announcement),
      beta.receiveAnnouncement(announcement),
      gamma.receiveAnnouncement(announcement),
    ]);

    const alphaPrice = parseFloat(ap!.payload.price.totalUsdc);
    const betaPrice  = parseFloat(bp!.payload.price.totalUsdc);
    const gammaPrice = parseFloat(gp!.payload.price.totalUsdc);

    expect(alphaPrice).to.be.lessThan(betaPrice);
    expect(betaPrice).to.be.lessThan(gammaPrice);
  });

  it('Gamma has highest past performance score', async () => {
    const announcement = makeAnnouncement();
    const [ap, bp, gp] = await Promise.all([
      new AlphaProducer(TEST_ADDRESS, 10).receiveAnnouncement(announcement),
      new BetaProducer(TEST_ADDRESS, 10).receiveAnnouncement(announcement),
      new GammaProducer(TEST_ADDRESS, 10).receiveAnnouncement(announcement),
    ]);

    const alphaScore = ap!.payload.capabilities.pastPerformanceScore;
    const betaScore  = bp!.payload.capabilities.pastPerformanceScore;
    const gammaScore = gp!.payload.capabilities.pastPerformanceScore;

    expect(gammaScore).to.be.greaterThan(betaScore);
    expect(gammaScore).to.be.greaterThan(alphaScore);
  });
});
