import { v4 as uuidv4 } from 'uuid';
import {
  ProducerAdapter,
  ConsumerAdapter,
  ChainAdapter,
  MppClient,
  EvaluationCriteria,
  ServiceRequirement,
  CnpStage,
  CnpMessage,
  TaskAnnouncementMessage,
  AwardMessage,
  RejectionMessage,
  DeliveryVerificationMessage,
} from '@black-river/core';
import { Evaluator } from './cnp/Evaluator';
import { BidCollector } from './cnp/BidCollector';
import { ConsoleLogger, Logger } from './Logger';

export interface BrokerConfig {
  brokerId: string;
  bidDeadlineMs: number;       // How long to wait for producer proposals (default 5000ms)
  maxReSolicitations: number;  // How many times to re-solicit before failing (default 1)
  evaluationCriteria: EvaluationCriteria;
}

export interface CycleResult {
  requirementId: string;
  conversationId: string;
  contractAddress: string;
  awardedProducerId: string;
  paymentTxHash: string;
  success: true;
}

export interface CycleFailure {
  requirementId: string;
  conversationId: string;
  reason: string;
  success: false;
}

/**
 * BrokerAgent — Core orchestrator for the Contract Net Protocol lifecycle.
 *
 * Depends only on interfaces from @black-river/core. Never imports from
 * simulators or any concrete implementation package. All dependencies are
 * injected at construction time.
 *
 * Phase 3 integration: swap ProducerAdapter implementations; broker unchanged.
 */
export class BrokerAgent {
  private readonly evaluator: Evaluator;
  private readonly bidCollector: BidCollector;
  private readonly logger: Logger;

  constructor(
    private readonly config: BrokerConfig,
    private readonly producers: ProducerAdapter[],
    private readonly chain: ChainAdapter,
    private readonly mpp: MppClient,
    logger?: Logger
  ) {
    this.logger = logger ?? new ConsoleLogger('BrokerAgent');
    this.evaluator = new Evaluator(config.evaluationCriteria);
    this.bidCollector = new BidCollector(this.logger);
  }

  /**
   * Run a complete CNP procurement cycle for a consumer requirement.
   * Returns either a successful CycleResult or a CycleFailure.
   */
  async runCycle(
    consumer: ConsumerAdapter,
    reSolicitationCount = 0
  ): Promise<CycleResult | CycleFailure> {
    const requirement = await consumer.submitRequirement();
    const requirementId = requirement.requirementId;
    const conversationId = uuidv4();

    this.logger.info(`── CYCLE START ── ${requirementId}`);
    this.logger.info(`Stage: TASK_ANNOUNCEMENT`);

    // Deploy on-chain procurement contract (starts in TASK_ANNOUNCEMENT)
    const { contractAddress } = await this.chain.createProcurementContract(
      requirementId,
      consumer.consumerAddress,
      requirement.budgetCeilingUsdc
    );
    this.logger.info(`Contract deployed: ${contractAddress}`);

    // Transition contract to BID_SUBMISSION, then collect bids
    await this.chain.transitionContract(contractAddress, CnpStage.BID_SUBMISSION, conversationId,
      { producersSolicited: String(this.producers.length) });

    const announcement = this.buildAnnouncement(requirement, conversationId);
    this.logger.info(`Stage: BID_SUBMISSION — soliciting ${this.producers.length} producer(s)`);

    const { proposals } = await this.bidCollector.collect(
      announcement,
      this.producers,
      this.config.bidDeadlineMs
    );

    this.logger.info(`BID_SUBMISSION complete — ${proposals.length} proposal(s) received`);

    const scored = this.evaluator.evaluate(proposals, requirement);
    const qualified = scored.filter(s => !s.disqualified);

    if (qualified.length === 0) {
      if (reSolicitationCount < this.config.maxReSolicitations) {
        this.logger.warn(`No qualifying bids — re-soliciting (attempt ${reSolicitationCount + 1})`);
        // NOTE: re-solicitation deploys a fresh contract; current one is failed
        await this.chain.failContract(contractAddress, 'NO_QUALIFYING_BIDS_RESOLICITING');
        return this.runCycle(consumer, reSolicitationCount + 1);
      }

      this.logger.warn(`No qualifying bids after ${reSolicitationCount + 1} solicitation(s) — failing contract`);
      await this.chain.failContract(contractAddress, 'NO_QUALIFYING_BIDS');
      await this.notifyRejections(scored.map(s => s.proposal), 'NO_AWARD', conversationId);
      return { requirementId, conversationId, reason: 'NO_QUALIFYING_BIDS', success: false };
    }

    const winner = qualified[0];
    const losers = scored.filter(s => s !== winner);
    const winnerProducerId = winner.proposal.payload.producerId;
    const winnerProducerAddress = winner.proposal.payload.producerAddress;

    this.logger.info(
      `AWARD — ${winnerProducerId} selected ` +
      `(score: ${winner.score.toFixed(3)}, price: ${winner.proposal.payload.price.totalUsdc} USDC)`
    );

    // Transition contract to AWARD on-chain
    await this.chain.transitionContract(contractAddress, CnpStage.AWARD, conversationId,
      { score: winner.score.toFixed(3), price: winner.proposal.payload.price.totalUsdc },
      winnerProducerAddress
    );

    // Notify winner off-chain
    const awardMsg = this.buildAwardMessage(requirement, winner.proposal, contractAddress, conversationId);
    try {
      await this.producers.find(p => p.producerId === winnerProducerId)!.receiveAward(awardMsg);
    } catch {
      this.logger.warn(`Award acknowledgement failed from ${winnerProducerId}`);
      await this.chain.failContract(contractAddress, 'AWARD_ACK_FAILED');
      return { requirementId, conversationId, reason: 'AWARD_ACK_FAILED', success: false };
    }

    await this.notifyRejections(losers.map(s => s.proposal), 'OUTSCORED', conversationId);

    // Consumer approves escrow
    const { approved } = await consumer.notifyAward(awardMsg.payload);
    if (!approved) {
      await this.chain.failContract(contractAddress, 'CONSUMER_REJECTED_AWARD');
      return { requirementId, conversationId, reason: 'CONSUMER_REJECTED_AWARD', success: false };
    }

    // Deposit escrow (contract must be in AWARD stage — it is)
    await this.chain.escrowPayment(contractAddress, winner.proposal.payload.price.totalUsdc, consumer.consumerAddress);

    // Transition to EXECUTION
    await this.chain.transitionContract(contractAddress, CnpStage.EXECUTION, conversationId,
      { escrowAmount: winner.proposal.payload.price.totalUsdc });
    this.logger.info(`Stage: EXECUTION — escrow deposited, execution underway`);

    // Wait for delivery report from winner
    this.logger.info(`Waiting for delivery report from ${winnerProducerId}...`);
    const winnerAdapter = this.producers.find(p => p.producerId === winnerProducerId)!;
    const deliveryReport = await winnerAdapter.reportDelivery();

    this.logger.info(
      `DELIVERY — report received, evidence: ${deliveryReport.payload.evidenceUri}`
    );

    // Transition to DELIVERY
    await this.chain.transitionContract(contractAddress, CnpStage.DELIVERY, conversationId,
      { evidenceUri: deliveryReport.payload.evidenceUri });

    // Verify delivery and release escrowed payment (transitions to PAYMENT)
    const { txHash: paymentTxHash } = await this.chain.verifyAndRelease(contractAddress, winnerProducerAddress);
    this.logger.info(`PAYMENT — ${winner.proposal.payload.price.totalUsdc} USDC released, tx: ${paymentTxHash}`);

    // MPP payment layer
    await this.mpp.initiatePayment({
      paymentId: conversationId,
      amountUsdc: winner.proposal.payload.price.totalUsdc,
      recipientAddress: winnerProducerId,
      memoContractId: contractAddress,
      memoInvoiceId: requirementId,
    });

    // Final notification to consumer
    const verificationMsg: DeliveryVerificationMessage = {
      messageId: uuidv4(),
      conversationId,
      stage: CnpStage.PAYMENT,
      senderId: this.config.brokerId,
      recipientId: consumer.consumerId,
      timestamp: new Date().toISOString(),
      payload: { type: 'DELIVERY_VERIFICATION', requirementId, accepted: true, paymentTxHash },
    };
    await consumer.notifyDeliveryOutcome(verificationMsg.payload);

    this.logger.info(`── CYCLE COMPLETE ── ${requirementId}\n`);

    return {
      requirementId,
      conversationId,
      contractAddress,
      awardedProducerId: winner.proposal.payload.producerId,
      paymentTxHash,
      success: true,
    };
  }

  // ─── Private helpers ──────────────────────────────────────────────────

  private buildAnnouncement(
    requirement: ServiceRequirement,
    conversationId: string
  ): TaskAnnouncementMessage {
    const deadlineMs = this.config.bidDeadlineMs;
    return {
      messageId: uuidv4(),
      conversationId,
      stage: CnpStage.TASK_ANNOUNCEMENT,
      senderId: this.config.brokerId,
      recipientId: 'ALL_PRODUCERS',
      timestamp: new Date().toISOString(),
      payload: {
        type: 'TASK_ANNOUNCEMENT',
        requirement,
        deadlineForProposals: new Date(Date.now() + deadlineMs).toISOString(),
        evaluationCriteria: {
          priceWeight: this.config.evaluationCriteria.priceWeight,
          availabilityWeight: this.config.evaluationCriteria.availabilityWeight,
          pastPerformanceWeight: this.config.evaluationCriteria.pastPerformanceWeight,
          minimumPastPerformanceScore: this.config.evaluationCriteria.minimumPastPerformanceScore,
        },
      },
    };
  }

  private buildAwardMessage(
    requirement: ServiceRequirement,
    proposal: ReturnType<typeof this.evaluator.evaluate>[0]['proposal'],
    contractAddress: string,
    conversationId: string
  ): AwardMessage {
    return {
      messageId: uuidv4(),
      conversationId,
      stage: CnpStage.AWARD,
      senderId: this.config.brokerId,
      recipientId: proposal.payload.producerId,
      timestamp: new Date().toISOString(),
      payload: {
        type: 'AWARD',
        requirementId: requirement.requirementId,
        proposalId: proposal.payload.proposalId,
        producerId: proposal.payload.producerId,
        contractAddress,
        escrowTxHash: '',
        executionDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
    };
  }

  private async notifyRejections(
    proposals: CnpMessage<any>[],
    reason: 'OUTSCORED' | 'NO_AWARD' | 'PRICE_EXCEEDED_BUDGET',
    conversationId: string
  ): Promise<void> {
    for (const proposal of proposals) {
      const producer = this.producers.find(p => p.producerId === proposal.payload.producerId);
      if (!producer) continue;

      const rejection: RejectionMessage = {
        messageId: uuidv4(),
        conversationId,
        stage: CnpStage.BID_SUBMISSION,
        senderId: this.config.brokerId,
        recipientId: proposal.payload.producerId,
        timestamp: new Date().toISOString(),
        payload: {
          type: 'REJECTION',
          requirementId: proposal.payload.requirementId,
          proposalId: proposal.payload.proposalId,
          reason,
        },
      };

      await producer.receiveRejection(rejection).catch(() => {});
    }
  }

}
