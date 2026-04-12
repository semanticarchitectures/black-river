import { v4 as uuidv4 } from 'uuid';
import {
  ProducerAdapter,
  TaskAnnouncementMessage,
  ProposalMessage,
  AwardMessage,
  RejectionMessage,
  DeliveryReportMessage,
  CnpStage,
  ProposalPrice,
  AvailabilityWindow,
  ProducerCapabilities,
} from '@black-river/core';

export interface ProducerProfile {
  producerId: string;
  walletAddress: string;      // ETH address for on-chain award and payment
  priceUsdc: string;          // Total price for a standard surveillance engagement
  mobilizationTimeMinutes: number;
  pastPerformanceScore: number; // 0.0–1.0
  droneModels: string[];
  sensorTypes: string[];
  maxFlightTimeMinutes: number;
  certificationsHeld: string[];
  deliveryDelayMs: number;    // How long to simulate service execution before reporting delivery
}

/**
 * Base class for simulated producer agents.
 * Each subclass provides a profile; the base handles CNP message handling.
 *
 * All simulated producers implement the real ProducerAdapter interface.
 * They are intentionally dumb — they always bid if the price fits within
 * their configured profile, with no strategic behavior.
 */
export abstract class BaseProducerSimulator implements ProducerAdapter {
  protected lastAward: AwardMessage | null = null;
  protected profile: ProducerProfile;

  constructor(profile: ProducerProfile) {
    this.profile = profile;
  }

  get producerId(): string {
    return this.profile.producerId;
  }

  async receiveAnnouncement(announcement: TaskAnnouncementMessage): Promise<ProposalMessage | null> {
    const req = announcement.payload.requirement;

    // Simple availability check: bid if the time window fits
    const reqStart = new Date(req.startNotBefore).getTime();
    const reqEnd = new Date(req.startNotAfter).getTime();
    const canMobilize = reqEnd - reqStart > this.profile.mobilizationTimeMinutes * 60 * 1000;

    if (!canMobilize) {
      return null; // decline
    }

    const proposal: ProposalMessage = {
      messageId: uuidv4(),
      conversationId: announcement.conversationId,
      stage: CnpStage.BID_SUBMISSION,
      senderId: this.profile.producerId,
      recipientId: announcement.senderId,
      timestamp: new Date().toISOString(),
      payload: {
        type: 'PROPOSAL',
        requirementId: req.requirementId,
        proposalId: uuidv4(),
        producerId: this.profile.producerId,
        producerAddress: this.profile.walletAddress,
        price: this.buildPrice(req.durationHours),
        availability: this.buildAvailability(req),
        capabilities: this.buildCapabilities(),
        proposalExpiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      },
    };

    return proposal;
  }

  async receiveAward(award: AwardMessage): Promise<void> {
    this.lastAward = award;
  }

  async receiveRejection(rejection: RejectionMessage): Promise<void> {
    // Log internally; no action required
  }

  async reportDelivery(): Promise<DeliveryReportMessage> {
    if (!this.lastAward) {
      throw new Error(`${this.producerId}: reportDelivery called before receiveAward`);
    }

    // Simulate execution time
    await new Promise(resolve => setTimeout(resolve, this.profile.deliveryDelayMs));

    const award = this.lastAward;
    const report: DeliveryReportMessage = {
      messageId: uuidv4(),
      conversationId: award.conversationId,
      stage: CnpStage.DELIVERY,
      senderId: this.profile.producerId,
      recipientId: award.senderId,
      timestamp: new Date().toISOString(),
      payload: {
        type: 'DELIVERY_REPORT',
        requirementId: award.payload.requirementId,
        proposalId: award.payload.proposalId,
        producerId: this.profile.producerId,
        deliveryTimestamp: new Date().toISOString(),
        evidenceUri: `sim://delivery/${award.payload.requirementId}/${this.profile.producerId}`,
        deliverables: [
          { deliverableType: 'VIDEO', uri: `sim://video/${uuidv4()}.mp4` },
          { deliverableType: 'PHOTO_SET', uri: `sim://photos/${uuidv4()}.zip` },
        ],
      },
    };

    return report;
  }

  private buildPrice(durationHours: number): ProposalPrice {
    const basePrice = parseFloat(this.profile.priceUsdc);
    return {
      totalUsdc: basePrice.toFixed(2),
      breakdown: [
        { description: 'Flight operations', amountUsdc: (basePrice * 0.7).toFixed(2) },
        { description: 'Data processing', amountUsdc: (basePrice * 0.2).toFixed(2) },
        { description: 'Reporting', amountUsdc: (basePrice * 0.1).toFixed(2) },
      ],
    };
  }

  private buildAvailability(req: TaskAnnouncementMessage['payload']['requirement']): AvailabilityWindow {
    return {
      startAt: req.startNotBefore,
      endAt: req.startNotAfter,
      mobilizationTimeMinutes: this.profile.mobilizationTimeMinutes,
    };
  }

  private buildCapabilities(): ProducerCapabilities {
    return {
      droneModels: this.profile.droneModels,
      maxFlightTimeMinutes: this.profile.maxFlightTimeMinutes,
      sensorTypes: this.profile.sensorTypes,
      pastPerformanceScore: this.profile.pastPerformanceScore,
      certificationsHeld: this.profile.certificationsHeld,
    };
  }
}
